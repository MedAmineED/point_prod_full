import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Activity, AgentStatus, PointProdStatus, Prisma, PublishMode } from '@prisma/client';
import { ActivitiesService } from '../activities/activities.service';
import { ActivityDefinition, applyCorrection, columnLevel, ColumnDef, CorrectionValues, kpiLevel, KpiLevel, kpiPercent, RowValues } from '../activities/definitions/activity-definition';
import { definitionFor } from '../activities/definitions/registry';
import { StoredKpiValue } from '../activities/extensions/activity-extension';
import { extensionsFor } from '../activities/extensions/registry';
import { pointProdMode } from '../activities/permissions';
import { SessionUser } from '../auth/auth.decorators';
import { AuditService } from '../audit/audit.service';
import { AppConfig } from '../config/app-config';
import { addDays, dayRange, fromDbDate, todayIn, toDbDate } from '../common/dates';
import { MailService, NotificationList, NotificationTable } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { hasNews, isProductionDay, publishingView, PublishingView } from './publish-schedule';

export interface PointProdRow extends RowValues {
  agentId: number;
  matricule: string | null;
  name: string;
  email: string | null;
  teamId: number;
  teamName: string;
}

export interface PointProdTable {
  columns: ColumnDef[];
  rows: PointProdRow[];
  totals: RowValues;
  /** By agent id. Only for admins: the published point prod does not say what was corrected. */
  corrections?: Record<number, CorrectionView>;
}

export interface CorrectionView {
  values: CorrectionValues;
  /** The values the sources give, shown next to the corrected ones. */
  computed: RowValues;
  updatedBy: string;
  updatedAt: Date;
}

export interface KpiView {
  key: string;
  label: string;
  hint?: string;
  source: string;
  decimals: number;
  value: number | null;
  level: KpiLevel | null;
  capturedAt: Date | string | null;
  /** Typed by an admin instead of read from the source. */
  manual: { by: string | null; at: Date | string } | null;
}

interface Snapshot extends PointProdTable {
  generatedAt: string;
  kpis?: StoredKpiValue[];
}

@Injectable()
export class PointProdService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activities: ActivitiesService,
    private readonly mail: MailService,
    private readonly config: AppConfig,
    // Tests build the service by hand; describing a change outside a request is a no-op.
    private readonly audit: AuditService = new AuditService(prisma),
  ) {}

  private readonly logger = new Logger('PointProd');
  /** Activities being published automatically right now (scheduler and robot hook never overlap). */
  private readonly publishing = new Set<number>();

  today = () => todayIn(this.config.timeZone);

  /** Point prod computed from the stored sales and leads (what admins review). */
  async computeLive(activity: Activity, day: string, teamIds?: number[]): Promise<PointProdTable> {
    const definition = definitionFor(activity.definition);
    const extensions = extensionsFor(definition);
    const date = toDbDate(day);
    const agents = await this.prisma.agent.findMany({
      where: {
        team: { activityId: activity.id },
        deletedAt: null,
        status: AgentStatus.ACTIVE,
        ...(teamIds ? { teamId: { in: teamIds } } : {}),
      },
      include: { team: { select: { name: true } } },
      orderBy: { fullName: 'asc' },
    });
    const agentIds = agents.map((a) => a.id);
    const [sales, leads, corrections, extensionDays] = await Promise.all([
      this.prisma.sale.findMany({
        // Sales an admin took out of the figures stay stored but no longer count.
        where: { activityId: activity.id, saleDate: date, agentId: { in: agentIds }, removedAt: null },
        select: { agentId: true, externalId: true, opportunityName: true, recordType: true, phone: true, isCyber: true },
      }),
      this.prisma.leadStat.findMany({ where: { activityId: activity.id, date, agentId: { in: agentIds } } }),
      this.prisma.agentCorrection.findMany({ where: { date, agentId: { in: agentIds } }, include: { updatedBy: { select: { name: true } } } }),
      Promise.all(extensions.map((extension) => extension.computeDay({ prisma: this.prisma, activity, date, agents, teamIds }))),
    ]);
    const correctionViews: Record<number, CorrectionView> = {};

    const rows: PointProdRow[] = agents.map((agent) => {
      const computed = definition.computeRow({
        sales: sales.filter((s) => s.agentId === agent.id),
        leads: leads.filter((l) => l.agentId === agent.id).reduce((n, l) => n + l.leads, 0),
      });
      const correction = corrections.find((c) => c.agentId === agent.id);
      const values = correction?.values as CorrectionValues | undefined;
      if (correction && values) correctionViews[agent.id] = { values, computed, updatedBy: correction.updatedBy.name, updatedAt: correction.updatedAt };
      return {
        agentId: agent.id,
        matricule: agent.matricule,
        name: agent.fullName,
        email: agent.email,
        teamId: agent.teamId,
        teamName: agent.team.name,
        ...applyCorrection(definition, computed, values),
        ...merge(extensionDays.map((extensionDay) => extensionDay.rows.get(agent.id) ?? {})),
      };
    });
    return {
      columns: pointProdColumns(definition),
      rows: rankRows(definition, rows),
      totals: { ...definition.computeTotals(rows), ...merge(extensionDays.map((extensionDay) => extensionDay.totals)) },
      corrections: correctionViews,
    };
  }

  /** The robot's KPIs of the day, then those of the definition's extensions; values typed by an admin win. */
  private async storedKpis(activity: Activity, day: string): Promise<StoredKpiValue[]> {
    const date = toDbDate(day);
    const own: StoredKpiValue[] = await this.prisma.dayKpi.findMany({ where: { activityId: activity.id, date }, select: { key: true, value: true, capturedAt: true } });
    const extra = await Promise.all(extensionsFor(definitionFor(activity.definition)).map((extension) => extension.storedKpis(this.prisma, activity, date)));
    const overrides = await this.prisma.kpiOverride.findMany({ where: { activityId: activity.id, date }, include: { updatedBy: { select: { name: true } } } });
    const sources = own.concat(...extra).filter((k) => !overrides.some((o) => o.key === k.key));
    return sources.concat(overrides.map((o) => ({ key: o.key, value: o.value, capturedAt: o.updatedAt, manual: { by: o.updatedBy.name, at: o.updatedAt } })));
  }

  /** An admin types a KPI's value for a day (a ratio, null for "no data"), or gives it back to its source. */
  async setKpi(slug: string, day: string, key: string, value: number | null | undefined, user: SessionUser) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException('Invalid date');
    if (day > this.today()) throw new BadRequestException('Cannot set a KPI for a future day');
    const activity = await this.activities.requireAccess(slug, user);
    this.activities.requirePermission(activity, user, 'canCorrect');
    // A KPI is the whole activity's: a team leader's rights do not reach it.
    if (await this.activities.scope(activity, user)) throw new ForbiddenException('Only the whole activity’s managers set its KPIs');
    const definition = definitionFor(activity.definition);
    const kpi = [...(definition.kpis ?? []), ...extensionsFor(definition).flatMap((extension) => extension.kpis)].find((k) => k.key === key);
    if (!kpi) throw new NotFoundException(`Unknown KPI "${key}"`);
    if (value !== undefined && value !== null && !(Number.isFinite(value) && value >= 0 && value <= 10)) throw new BadRequestException('The value must be a ratio between 0 and 10');
    const date = toDbDate(day);
    const before = kpiViews(definition, await this.storedKpis(activity, day)).find((k) => k.key === key)!;
    const where = { activityId_date_key: { activityId: activity.id, date, key } };
    if (value === undefined) await this.prisma.kpiOverride.deleteMany({ where: { activityId: activity.id, date, key } });
    else await this.prisma.kpiOverride.upsert({ where, create: { activityId: activity.id, date, key, value, updatedById: user.id }, update: { value, updatedById: user.id } });
    await this.prisma.pointProd.updateMany({ where: { activityId: activity.id, date, status: PointProdStatus.PUBLISHED }, data: { changedSincePublish: true } });
    const after = kpiViews(definition, await this.storedKpis(activity, day)).find((k) => k.key === key)!;
    const shown = (k: KpiView) => `${k.value === null ? 'No data' : formatKpi(k.value, k.decimals)} (${k.manual ? `saisi par ${k.manual.by}` : k.source})`;
    this.audit.describe({
      action: value === undefined ? 'kpi.clear' : 'kpi.set', activityId: activity.id, target: `kpi:${key}`, date: day,
      summary: `${kpi.label} du ${formatDayFr(day)} : ${shown(before)} → ${shown(after)}`,
      before: { valeur: before.value, saisie: before.manual ?? null }, after: { valeur: after.value, saisie: after.manual ?? null },
    });
    return this.view(slug, day, user);
  }

  /** Default views stay role-based; explicit pages select an authorized live view or a frozen snapshot. */
  async view(slug: string, day: string, user: SessionUser, requestedMode?: string) {
    const activity = await this.activities.requireAccess(slug, user);
    const live = pointProdMode(user, activity.id, requestedMode) === 'live';
    const date = toDbDate(day);
    const [pointProd, lastRun] = await Promise.all([
      this.prisma.pointProd.findUnique({
        where: { activityId_date: { activityId: activity.id, date } },
        include: { publishedBy: { select: { name: true } } },
      }),
      this.prisma.ingestionRun.findFirst({ where: { activityId: activity.id }, orderBy: { startedAt: 'desc' } }),
    ]);

    let table: PointProdTable;
    if (live) {
      table = await this.computeLive(activity, day);
    } else {
      table = this.fromSnapshot(activity, pointProd?.status === PointProdStatus.PUBLISHED ? pointProd.snapshot : null);
    }

    const published = pointProd?.status === PointProdStatus.PUBLISHED ? (pointProd.snapshot as unknown as Snapshot | null)?.kpis : undefined;
    const kpis = kpiViews(definitionFor(activity.definition), live ? await this.storedKpis(activity, day) : (published ?? []));

    return {
      activity: { slug: activity.slug, name: activity.name, publicEnabled: activity.publicEnabled, testMode: activity.testMode },
      date: day,
      mode: live ? 'live' : 'published',
      available: live || pointProd?.status === PointProdStatus.PUBLISHED,
      ...table,
      teams: teamBreakdown(definitionFor(activity.definition), table.rows),
      kpis,
      meta: {
        status: pointProd?.status ?? PointProdStatus.DRAFT,
        lastDataAt: pointProd?.lastDataAt ?? null,
        publishedAt: pointProd?.publishedAt ?? null,
        publishedBy: pointProd?.publishedBy?.name ?? null,
        /** Published by the schedule or after a robot run, not by someone pressing Publier. */
        publishedAutomatically: Boolean(pointProd?.publishedAt && pointProd.publishedById === null),
        changedSincePublish: pointProd?.changedSincePublish ?? false,
        publishing: publishingView(activity, new Date(), this.config.timeZone) as PublishingView,
        lastRun: lastRun && { status: lastRun.status, finishedAt: lastRun.finishedAt ?? lastRun.startedAt, message: lastRun.message },
      },
    };
  }

  async publish(slug: string, day: string, user: SessionUser) {
    if (day > this.today()) throw new BadRequestException('Cannot publish a future day');
    const activity = await this.activities.requireAccess(slug, user);
    this.activities.requirePermission(activity, user, 'canPublish');
    await this.publishDay(activity, day, user.id);
    // Publishing is initiated from the draft, even when the account defaults to published data.
    return this.view(slug, day, user, 'live');
  }

  /**
   * Publishes today's point prod without anyone pressing Publier (chosen time or robot run), when the
   * activity's setting asks for it and there is something new. Journaled as "Publication automatique".
   * Never throws: a failed automatic publication is journaled and logged, the next one tries again.
   */
  async publishAutomatically(activity: Activity, trigger: string, journalFailure = true): Promise<boolean> {
    if (this.publishing.has(activity.id)) return false;
    this.publishing.add(activity.id);
    const day = this.today();
    const path = `/api/activities/${activity.slug}/point-prod/${day}/publish`;
    try {
      const table = await this.publishDay(activity, day, null);
      const summary = table.columns.filter((c) => c.emailSummary).map((c) => `${c.label} ${formatValue(table.totals[c.key], c)}`).join(', ');
      await this.audit.system({
        action: 'point-prod.publish.auto', activityId: activity.id, target: `point-prod:${day}`, date: day,
        summary: `Point prod ${activity.name} du ${formatDayFr(day)} publié automatiquement (${trigger})${summary ? ` : ${summary}` : ''}`,
        extra: { déclencheur: trigger, totaux: table.totals },
      }, { method: 'AUTO', path, outcome: 'ok', status: 200 });
      return true;
    } catch (err) {
      this.logger.error(`Automatic publication of ${activity.slug} failed: ${(err as Error).message}`);
      // Retried every minute until it works; the journal says it once.
      if (journalFailure) await this.audit.system({
        action: 'point-prod.publish.auto', activityId: activity.id, target: `point-prod:${day}`, date: day,
        summary: `Point prod ${activity.name} du ${formatDayFr(day)} non publié automatiquement (${trigger})`,
      }, { method: 'AUTO', path, outcome: 'error', status: 500, error: (err as Error).message }).catch(() => undefined);
      return false;
    } finally {
      this.publishing.delete(activity.id);
    }
  }

  /** A chosen time that could not publish because nothing was received today: said once in the journal. */
  async journalNotPublished(activity: Activity, trigger: string, reason: string) {
    const day = this.today();
    this.logger.warn(`${activity.slug}: ${trigger}, not published: ${reason}`);
    await this.audit.system({
      action: 'point-prod.publish.auto', activityId: activity.id, target: `point-prod:${day}`, date: day,
      summary: `Point prod ${activity.name} du ${formatDayFr(day)} non publié (${trigger}) : ${reason}`,
    }, { method: 'AUTO', path: `/api/activities/${activity.slug}/point-prod/${day}/publish`, outcome: 'error', status: 409, error: reason }).catch(() => undefined);
  }

  /** After a robot run: publishes today when the activity is on automatic, it is a production day and the figures changed. */
  async afterRun(activityId: number, now = new Date()) {
    const activity = await this.prisma.activity.findUnique({ where: { id: activityId } });
    if (!activity?.active || activity.publishMode !== PublishMode.AUTO || !isProductionDay(this.config.timeZone, now)) return;
    if (hasNews(await this.dayState(activity.id, this.today()))) {
      await this.publishAutomatically(activity, 'après le passage du robot');
    }
  }

  dayState(activityId: number, day: string) {
    return this.prisma.pointProd.findUnique({
      where: { activityId_date: { activityId, date: toDbDate(day) } },
      select: { status: true, lastDataAt: true, publishedAt: true, changedSincePublish: true },
    });
  }

  /** Freezes the day's live figures as its published point prod and emails them; `publishedById` null is automatic. */
  private async publishDay(activity: Activity, day: string, publishedById: number | null): Promise<PointProdTable> {
    const table = await this.computeLive(activity, day);
    const storedKpis = await this.storedKpis(activity, day);
    const { corrections: _, ...published } = table;
    const snapshot: Snapshot = { ...published, kpis: storedKpis, generatedAt: new Date().toISOString() };
    const date = toDbDate(day);
    const data = {
      status: PointProdStatus.PUBLISHED,
      publishedAt: new Date(),
      publishedById,
      snapshot: snapshot as unknown as Prisma.InputJsonValue,
      changedSincePublish: false,
    };
    await this.prisma.pointProd.upsert({
      where: { activityId_date: { activityId: activity.id, date } },
      create: { activityId: activity.id, date, ...data },
      update: data,
    });

    await this.mail.notify({
      event: 'published',
      activitySlug: activity.slug,
      tone: 'info',
      label: null,
      subject: `[Point Prod] ${activity.name} du ${formatDayFr(day)}`,
      title: `Point prod ${activity.name} du ${formatDayFr(day)}`,
      summary: table.columns.filter((c) => c.emailSummary).map((c) => ({ label: c.label, value: formatValue(table.totals[c.key], c), level: columnLevel(table.totals[c.key], c) })),
      kpis: kpiViews(definitionFor(activity.definition), storedKpis).map((k) => ({ label: k.label, value: k.value === null ? 'No data' : formatKpi(k.value, k.decimals), level: k.level })),
      lists: pointProdEmailLists(definitionFor(activity.definition), table),
      facts: [],
      link: `${this.config.webUrl}/activities/${activity.slug}?date=${day}`,
      linkLabel: 'Ouvrir le point prod',
    });
    return table;
  }

  /**
   * The day's published point prod for anyone on the company's network, without an account:
   * always today, and only what agents may see of each other.
   */
  async publicView(slug: string) {
    const activity = await this.prisma.activity.findUnique({ where: { slug } });
    if (!activity?.active || !activity.publicEnabled) throw new NotFoundException('Unknown point prod');
    const date = this.today();
    const pointProd = await this.prisma.pointProd.findUnique({ where: { activityId_date: { activityId: activity.id, date: toDbDate(date) } } });
    const published = pointProd?.status === PointProdStatus.PUBLISHED ? pointProd : null;
    const definition = definitionFor(activity.definition);
    const hidden = extensionsFor(definition).flatMap((extension) => extension.privateRowKeys);
    const table = this.fromSnapshot(activity, published?.snapshot ?? null);
    return {
      activity: { name: activity.name, testMode: activity.testMode },
      date,
      available: Boolean(published),
      publishedAt: published?.publishedAt ?? null,
      columns: table.columns,
      rows: table.rows.map((row) => publicRow(row, hidden)),
      totals: table.totals,
      teams: teamBreakdown(definition, table.rows),
      // The public page says a value was typed by hand, not by whom.
      kpis: kpiViews(definition, (published?.snapshot as unknown as Snapshot | null)?.kpis ?? []).map((k) => ({ ...k, manual: k.manual ? { by: null, at: k.manual.at } : null })),
    };
  }

  /** Sets or removes (null) an admin's corrections of an agent's day; the robot never touches them. */
  async correct(slug: string, day: string, agentId: number, changes: Record<string, unknown>, user: SessionUser) {
    if (day > this.today()) throw new BadRequestException('Cannot correct a future day');
    const activity = await this.activities.requireAccess(slug, user);
    this.activities.requirePermission(activity, user, 'canCorrect');
    const scope = await this.activities.scope(activity, user);
    const agent = await this.prisma.agent.findFirst({ where: { id: agentId, deletedAt: null, team: { activityId: activity.id }, ...(scope ? { teamId: { in: scope } } : {}) } });
    if (!agent) throw new NotFoundException('Agent not found');

    const editable = definitionFor(activity.definition).columns.filter((c) => c.editable).map((c) => c.key);
    const date = toDbDate(day);
    const key = { agentId_date: { agentId, date } };
    const existing = await this.prisma.agentCorrection.findUnique({ where: key });
    const previous = { ...(existing?.values as CorrectionValues | undefined) };
    const values = { ...previous };
    for (const [column, value] of Object.entries(changes)) {
      if (!editable.includes(column)) throw new BadRequestException(`"${column}" cannot be corrected`);
      if (value === null) delete values[column];
      else if (Number.isInteger(value) && (value as number) >= 0) values[column] = value as number;
      else throw new BadRequestException(`"${column}" must be a whole number, 0 or more`);
    }

    if (Object.keys(values).length === 0) {
      await this.prisma.agentCorrection.deleteMany({ where: { agentId, date } });
    } else {
      const data = { values, updatedById: user.id };
      await this.prisma.agentCorrection.upsert({ where: key, create: { activityId: activity.id, agentId, date, ...data }, update: data });
    }
    await this.prisma.pointProd.updateMany({
      where: { activityId: activity.id, date, status: PointProdStatus.PUBLISHED },
      data: { changedSincePublish: true },
    });
    const labelOf = (column: string) => definitionFor(activity.definition).columns.find((c) => c.key === column)?.label ?? column;
    const changed = [...new Set([...Object.keys(previous), ...Object.keys(values)])].filter((c) => previous[c] !== values[c]);
    this.audit.describe({
      action: 'point-prod.correct', activityId: activity.id, target: `agent:${agentId}`, date: day,
      summary: `Correction de ${agent.fullName} le ${formatDayFr(day)} : ${changed.map((c) => `${labelOf(c)} ${previous[c] ?? 'robot'} → ${values[c] ?? 'robot'}`).join(', ') || 'aucun changement'}`,
      before: previous, after: values,
    });
    return this.view(slug, day, user);
  }

  /** History follows the same mode and permissions as the page displaying it. */
  async history(slug: string, from: string, to: string, user: SessionUser, requestedMode?: string) {
    const activity = await this.activities.requireAccess(slug, user);
    const live = pointProdMode(user, activity.id, requestedMode) === 'live';
    const days = dayRange(from, to);
    const pointProds = await this.prisma.pointProd.findMany({
      where: { activityId: activity.id, date: { gte: toDbDate(days[0] ?? from), lte: toDbDate(to) } },
    });
    const byDay = new Map(pointProds.map((p) => [fromDbDate(p.date), p]));

    return Promise.all(
      days.map(async (day) => {
        const pp = byDay.get(day);
        const totals =
          live
            ? (await this.computeLive(activity, day)).totals
            : pp?.status === PointProdStatus.PUBLISHED
              ? this.fromSnapshot(activity, pp.snapshot).totals
              : null;
        return { date: day, status: pp?.status ?? null, totals };
      }),
    );
  }

  /** Marks the days touched by an ingestion; a published day becomes "changed since publish". */
  async touchDays(activityId: number, days: string[], changed: boolean) {
    for (const day of new Set(days)) {
      const date = toDbDate(day);
      const existing = await this.prisma.pointProd.findUnique({ where: { activityId_date: { activityId, date } } });
      await this.prisma.pointProd.upsert({
        where: { activityId_date: { activityId, date } },
        create: { activityId, date, lastDataAt: new Date() },
        update: {
          lastDataAt: new Date(),
          ...(changed && existing?.status === PointProdStatus.PUBLISHED ? { changedSincePublish: true } : {}),
        },
      });
    }
  }

  defaultRange() {
    const to = this.today();
    return { from: addDays(to, -13), to };
  }

  private fromSnapshot(activity: Activity, snapshot: Prisma.JsonValue | null): PointProdTable {
    const definition = definitionFor(activity.definition);
    if (!snapshot) return { columns: pointProdColumns(definition), rows: [], totals: {} };
    const stored = snapshot as unknown as Snapshot;
    // Ranked again because the snapshots of older days follow the ranking of their time.
    // Display settings (labels, colors) always follow the current definition; values come from the snapshot.
    return { columns: pointProdColumns(definition), rows: rankRows(definition, stored.rows), totals: stored.totals };
  }
}

/** A row without what identifies the person beyond their name, nor the extensions' private keys. */
export function publicRow({ email: _email, matricule: _matricule, ...row }: PointProdRow, hiddenKeys: string[] = []): Omit<PointProdRow, 'email' | 'matricule'> {
  for (const key of hiddenKeys) delete row[key];
  return row;
}

/** One object from several sets of row values, later ones winning. */
const merge = (values: RowValues[]): RowValues => values.reduce((all, part) => ({ ...all, ...part }), {});

export const formatDayFr = (day: string) => day.split('-').reverse().join('/');

/** What each team did, from the rows of the point prod. */
export function teamBreakdown(definition: ActivityDefinition, rows: PointProdRow[]) {
  const teams = new Map<number, { id: number; name: string; rows: PointProdRow[] }>();
  for (const row of rows) {
    const team = teams.get(row.teamId) ?? { id: row.teamId, name: row.teamName, rows: [] };
    team.rows.push(row);
    teams.set(row.teamId, team);
  }
  return [...teams.values()]
    .map(({ rows: teamRows, ...team }) => ({ ...team, agents: teamRows.length, totals: { ...definition.computeTotals(teamRows), ...merge(extensionsFor(definition).map((extension) => extension.teamTotals(teamRows))) } }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Best agents first on the definition's primary column, ties by name. */
export function rankRows<T extends { name: string } & RowValues>(definition: ActivityDefinition, rows: T[]): T[] {
  const primary = definition.columns.find((c) => c.primary)?.key;
  if (!primary) return rows;
  return [...rows].sort((a, b) => (Number(b[primary]) || 0) - (Number(a[primary]) || 0) || a.name.localeCompare(b.name));
}

/** The table of the point prod email: agents in ranking order, numbered from the first with a score. */
export function pointProdEmailTable({ columns, rows, totals }: PointProdTable): NotificationTable {
  const primary = columns.find((c) => c.primary)?.key;
  return {
    columns: columns.map((c) => c.shortLabel ?? c.label),
    rows: rows.map((row, i) =>
      columns.map((c) => {
        if (c.key !== 'name') return formatValue(row[c.key], c);
        return primary && Number(row[primary]) > 0 ? `${i + 1}. ${row.name}` : row.name;
      }),
    ),
    totals: columns.map((c) => (c.key === 'name' ? 'Total' : formatValue(totals[c.key], c))),
    cellLevels: rows.map(row => columns.map(column => columnLevel(row[column.key], column))),
    totalLevels: columns.map(column => columnLevel(totals[column.key], column)),
    mainColumn: columns.findIndex((c) => c.primary),
    quietRows: primary ? rows.flatMap((row, i) => (Number(row[primary]) > 0 ? [] : [i])) : [],
    columnGroups: columnGroupsOf(columns),
    columnTones: columns.map((c) => (c.format === 'text' ? null : c.tone ?? 'slate')),
  };
}

/** Runs of consecutive columns that share a group, as headings over the email's table; none when the definition groups nothing. */
function columnGroupsOf(columns: ColumnDef[]): NotificationTable['columnGroups'] {
  const groups: { label: string; first: number; last: number }[] = [];
  columns.forEach((column, i) => {
    if (!column.group) return;
    const last = groups[groups.length - 1];
    if (last && last.label === column.group && last.last === i - 1) last.last = i;
    else groups.push({ label: column.group, first: i, last: i });
  });
  return groups.length ? groups : undefined;
}

/** The whole activity, then one list per team when there are several, each with its own ranking. */
export function pointProdEmailLists(definition: ActivityDefinition, table: PointProdTable): NotificationList[] {
  const numeric = table.columns.filter((c) => c.format !== 'text' && !c.tableOnly);
  const list = (title: string, rows: PointProdRow[], totals: RowValues): NotificationList => ({
    title,
    meta: `${rows.length} agent${rows.length > 1 ? 's' : ''}`,
    stats: numeric.map((c) => ({ label: c.shortLabel ?? c.label, value: formatValue(totals[c.key], c), main: c.primary, level: columnLevel(totals[c.key], c) })),
    table: pointProdEmailTable({ ...table, rows, totals }),
  });
  const teams = teamBreakdown(definition, table.rows);
  return [
    list("Toute l'activité", table.rows, table.totals),
    ...(teams.length > 1 ? teams.map((t) => list(t.name, table.rows.filter((r) => r.teamId === t.id), t.totals)) : []),
  ];
}

// Every KPI of the definition and of its extensions is listed: one that was never read shows as "no data", like an empty one.
function kpiViews(definition: ActivityDefinition, stored: StoredKpiValue[]): KpiView[] {
  const kpis = [...(definition.kpis ?? []), ...extensionsFor(definition).flatMap((extension) => extension.kpis)];
  return kpis.map((kpi) => {
    const found = stored.find((s) => s.key === kpi.key);
    const value = found?.value ?? null;
    return { key: kpi.key, label: kpi.label, hint: kpi.hint, source: kpi.source, decimals: kpi.decimals ?? 0, value, level: kpiLevel(kpi, value), capturedAt: found?.capturedAt ?? null, manual: found?.manual ?? null };
  });
}

/** The definition's columns, then those its extensions add to the table. */
function pointProdColumns(definition: ActivityDefinition): ColumnDef[] {
  return [...definition.columns, ...extensionsFor(definition).flatMap((extension) => extension.columns)];
}

function formatValue(value: unknown, column: ColumnDef): string {
  if (value === null || value === undefined) return '—';
  return column.format === 'percent' ? `${(Number(value) * 100).toFixed(column.decimals ?? 1).replace('.', ',')} %` : String(value);
}

/** A KPI ratio as a percentage: whole ("48 %") or with the KPI's decimals ("25,0 %"). */
const formatKpi = (value: number, decimals: number): string =>
  decimals > 0 ? `${(value * 100).toFixed(decimals).replace('.', ',')} %` : `${kpiPercent(value)} %`;

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Activity, Agent, IngestionRun, Prisma, RunStatus, Team } from '@prisma/client';
import { definitionFor } from '../activities/definitions/registry';
import { AgentMatcher, displayName } from '../agents/agent-matcher';
import { AppConfig } from '../config/app-config';
import { toDbDate } from '../common/dates';
import { EmployeesService } from '../employees/employees.service';
import { DebordementService } from '../debordement/debordement.service';
import { B2bService } from '../b2b/b2b.service';
import { MailService } from '../mail/mail.service';
import { formatDayFr, PointProdService } from '../point-prod/point-prod.service';
import { PrismaService } from '../prisma/prisma.service';
import { FailRunDto, IngestDto, SourceDto, StartRunDto } from './ingest.dto';

interface StoreResult {
  salesInserted: number;
  leadsChanged: number;
  kpisChanged: number;
  agentsCreated: number;
  days: string[];
}

const EVENT_BY_STATUS = { SUCCESS: 'runSucceeded', PARTIAL: 'runPartial', FAILED: 'runFailed' } as const;
const TONE_BY_STATUS = { SUCCESS: 'ok', PARTIAL: 'warn', FAILED: 'error' } as const;

/** A source that answered with no rows brought nothing, so the run must not be reported as a success. */
export function markEmptySources(sources: SourceDto[]): SourceDto[] {
  return sources.map((s) => (s.status === 'success' && s.rows === 0 ? { ...s, status: 'failed', error: 'Aucune ligne reçue' } : s));
}

@Injectable()
export class IngestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pointProd: PointProdService,
    private readonly mail: MailService,
    private readonly config: AppConfig,
    private readonly employees: EmployeesService,
    private readonly debordement: DebordementService,
    private readonly b2b: B2bService,
  ) {}

  /** Called by the robot when it starts, so the run exists before data arrives. */
  async startRun(dto: StartRunDto) {
    const activity = await this.activity(dto.activity);
    const run = await this.prisma.ingestionRun.create({
      data: {
        activityId: activity.id,
        status: RunStatus.RUNNING,
        trigger: dto.trigger ?? 'manual',
        host: dto.host,
        startedAt: dto.startedAt ? new Date(dto.startedAt) : new Date(),
      },
    });
    return { runId: run.id };
  }

  /** Called by the robot when an extraction fails before any data can be sent. */
  async failRun(runId: number, dto: FailRunDto) {
    const run = await this.prisma.ingestionRun.findUnique({ where: { id: runId }, include: { activity: true } });
    if (!run) throw new NotFoundException(`Unknown run ${runId}`);
    // Already reported (by the API itself or the watchdog): one failure gives one email.
    if (run.status === RunStatus.FAILED) return { runId, status: RunStatus.FAILED };
    const sources = [...(dto.sources ?? [])];
    const debordementSource = await this.debordement.refresh(run.activity, runId);
    if (debordementSource) sources.push(debordementSource);
    const updated = await this.prisma.ingestionRun.update({
      where: { id: runId },
      data: { status: RunStatus.FAILED, finishedAt: new Date(), message: dto.message, details: { sources } as unknown as Prisma.InputJsonValue },
    });
    await this.notifyRun(run.activity, updated, RunStatus.FAILED, dto.message, sources, null);
    return { runId, status: RunStatus.FAILED };
  }

  async ingest(dto: IngestDto) {
    const activity = await this.activity(dto.activity);
    const team = await this.prisma.team.findUnique({ where: { activityId_slug: { activityId: activity.id, slug: dto.team } } });
    if (!team) throw new BadRequestException(`Unknown team "${dto.team}" for activity "${dto.activity}"`);

    const sources = markEmptySources(dto.sources);
    const runId = dto.runId ?? (await this.startRunRecord(activity.id, dto)).id;

    try {
      const result = await this.prisma.$transaction((tx) => this.store(tx, activity, team, runId, dto), { timeout: 60_000 });
      // Read Sheets in the backend, outside the original transaction. The robot payload is unchanged.
      const debordementSource = await this.debordement.refresh(activity, runId);
      if (debordementSource) sources.push(debordementSource);
      // B2B activities only: the agents' call log, read the same way (null for every other activity).
      const b2bCalls = await this.b2b.refresh(activity, runId);
      if (b2bCalls) sources.push(b2bCalls.source);
      const failed = sources.filter((s) => s.status !== 'success');
      // B2B leads arrive per queue; for every other activity queueLeads is absent and this is dto.leads.length.
      const leadsReceived = dto.leads.length + (dto.queueLeads?.length ?? 0);
      const hasData = dto.sales.length + dto.leads.length + (dto.kpis?.length ?? 0) + (dto.queueLeads?.length ?? 0) > 0 || Boolean(debordementSource?.status === 'success' && debordementSource.rows);
      const status = failed.length === 0 ? RunStatus.SUCCESS : hasData ? RunStatus.PARTIAL : RunStatus.FAILED;
      const message = failed.length ? `Source(s) en échec : ${failed.map((s) => `${s.name} (${s.error ?? 'erreur'})`).join(', ')}` : null;
      const run = await this.prisma.ingestionRun.update({
        where: { id: runId },
        data: {
          status,
          finishedAt: new Date(),
          salesReceived: dto.sales.length,
          salesInserted: result.salesInserted,
          leadsReceived,
          agentsCreated: result.agentsCreated,
          dataDate: result.days[0] ? toDbDate([...result.days].sort().at(-1)!) : null,
          message,
          details: { sources } as unknown as Prisma.InputJsonValue,
        },
      });
      await this.pointProd.touchDays(activity.id, result.days, result.salesInserted + result.leadsChanged + result.kpisChanged > 0 || Boolean(b2bCalls?.changed));
      await this.notifyRun(activity, run, status, message, sources, { ...result, salesReceived: dto.sales.length, leadsReceived });
      // Activities on automatic publication publish what this run brought (never fails the run).
      if (status !== RunStatus.FAILED) void this.pointProd.afterRun(activity.id).catch(() => undefined);
      return { runId, status, ...result, salesReceived: dto.sales.length, leadsReceived };
    } catch (err) {
      await this.failRun(runId, { message: `Erreur d'enregistrement : ${(err as Error).message}`, sources });
      throw err;
    }
  }

  private async store(tx: Prisma.TransactionClient, activity: Activity, team: Team, runId: number, dto: IngestDto): Promise<StoreResult> {
    const definition = definitionFor(activity.definition);
    // Deleted agents are included so their data keeps going to them instead of creating duplicates.
    const matcher = new AgentMatcher<Agent>(await tx.agent.findMany({ where: { team: { activityId: activity.id } } }));
    const directory = await this.employees.directory(tx);
    const takenMatricules = new Set((await tx.agent.findMany({ where: { matricule: { not: null } }, select: { matricule: true } })).map((a) => a.matricule));
    let agentsCreated = 0;

    // Agents get their company matricule as soon as the staff directory knows them.
    const withMatricule = async (agent: Agent): Promise<Agent> => {
      if (agent.matricule) return agent;
      const matricule = directory.matriculeFor(agent.email, agent.fullName, agent.salesforceName);
      if (!matricule || takenMatricules.has(matricule)) return agent;
      takenMatricules.add(matricule);
      return Object.assign(agent, await tx.agent.update({ where: { id: agent.id }, data: { matricule } }));
    };

    const resolve = async (value: string, kind: 'salesforceName' | 'email'): Promise<Agent> => {
      const normalized = kind === 'email' ? value.trim().toLowerCase() : value.trim();
      const found = matcher.find(normalized);
      if (!found) {
        const agent = await tx.agent.create({ data: { teamId: team.id, fullName: displayName(normalized), [kind]: normalized } });
        matcher.add(agent);
        agentsCreated++;
        return withMatricule(agent);
      }
      if (!found[kind]) {
        const updated = await tx.agent.update({ where: { id: found.id }, data: { [kind]: normalized } });
        Object.assign(found, updated);
      }
      return withMatricule(found);
    };

    // Sales: only opportunities not stored yet are added.
    const known = new Set(
      (await tx.sale.findMany({ where: { activityId: activity.id, externalId: { in: dto.sales.map((s) => s.externalId) } }, select: { externalId: true } }))
        .map((s) => s.externalId),
    );
    let fresh = dto.sales.filter((s, i, all) => !known.has(s.externalId) && all.findIndex((o) => o.externalId === s.externalId) === i);

    // Older extractions had no opportunity id and were keyed by opportunity name:
    // when the id arrives for such a sale, upgrade its key instead of adding it again.
    const legacy = await tx.sale.findMany({
      where: { activityId: activity.id, externalId: { in: fresh.map((s) => s.opportunityName) } },
      select: { id: true, externalId: true },
    });
    for (const old of legacy) {
      const sale = fresh.find((s) => s.opportunityName === old.externalId && s.externalId !== old.externalId);
      if (sale) await tx.sale.update({ where: { id: old.id }, data: { externalId: sale.externalId } });
    }
    const upgraded = new Set(legacy.map((l) => l.externalId));
    fresh = fresh.filter((s) => !upgraded.has(s.opportunityName));
    const rows: Prisma.SaleCreateManyInput[] = [];
    for (const sale of fresh) {
      const agent = await resolve(sale.agentName, 'salesforceName');
      rows.push({
        activityId: activity.id,
        agentId: agent.id,
        agentMatricule: agent.matricule,
        externalId: sale.externalId,
        agentName: sale.agentName,
        phone: sale.phone || null,
        opportunityName: sale.opportunityName,
        recordType: sale.recordType || null,
        offer: sale.offer || null,
        provider: sale.provider || null,
        stage: sale.stage || null,
        accountId: sale.accountId || null,
        saleDate: toDbDate(sale.date),
        isCyber: definition.classifySale(sale).isCyber,
        runId,
      });
    }
    const { count: salesInserted } = await tx.sale.createMany({ data: rows, skipDuplicates: true });

    // Sales stored before their account id was sent get it once (only the B2B job sends one).
    for (const sale of dto.sales) {
      if (!sale.accountId || !known.has(sale.externalId)) continue;
      await tx.sale.updateMany({ where: { activityId: activity.id, externalId: sale.externalId, accountId: null }, data: { accountId: sale.accountId } });
    }

    // Leads: running totals per agent and day, so each run replaces the stored value.
    let leadsChanged = 0;
    for (const lead of dto.leads) {
      // Diabolocom lists every account of the group; an unknown account without any lead
      // is not worth a new agent (known agents, e.g. from an imported roster, still get their zero).
      if (lead.leads === 0 && !matcher.find(lead.agentEmail.trim().toLowerCase())) continue;
      const agent = await resolve(lead.agentEmail, 'email');
      const key = { activityId: activity.id, date: toDbDate(lead.date), agentKey: lead.agentEmail.trim().toLowerCase() };
      const existing = await tx.leadStat.findUnique({ where: { activityId_date_agentKey: key } });
      if (existing?.leads === lead.leads && existing.agentId === agent.id) continue;
      await tx.leadStat.upsert({
        where: { activityId_date_agentKey: key },
        create: { ...key, agentId: agent.id, leads: lead.leads, runId },
        update: { agentId: agent.id, leads: lead.leads, runId },
      });
      leadsChanged++;
    }

    // Queue leads (B2B): running totals per agent, queue and day, like the leads above.
    const queueLeads = dto.queueLeads ?? [];
    for (const lead of queueLeads) {
      if (lead.leads === 0 && !matcher.find(lead.agentEmail.trim().toLowerCase())) continue;
      const agent = await resolve(lead.agentEmail, 'email');
      const key = { activityId: activity.id, date: toDbDate(lead.date), agentKey: lead.agentEmail.trim().toLowerCase(), queue: lead.queue.trim() };
      const existing = await tx.queueLeadStat.findUnique({ where: { activityId_date_agentKey_queue: key } });
      if (existing?.leads === lead.leads && existing.agentId === agent.id) continue;
      await tx.queueLeadStat.upsert({
        where: { activityId_date_agentKey_queue: key },
        create: { ...key, agentId: agent.id, leads: lead.leads, runId },
        update: { agentId: agent.id, leads: lead.leads, runId },
      });
      leadsChanged++;
    }

    // KPIs: one value per day, each run replaces it (a null value is "no data at the source").
    const kpis = dto.kpis ?? [];
    let kpisChanged = 0;
    for (const kpi of kpis) {
      if (!definition.kpis?.some((k) => k.key === kpi.key)) throw new BadRequestException(`Unknown KPI "${kpi.key}" for activity "${activity.slug}"`);
      const value = kpi.value ?? null;
      const key = { activityId: activity.id, date: toDbDate(kpi.date), key: kpi.key };
      const existing = await tx.dayKpi.findUnique({ where: { activityId_date_key: key } });
      if (!existing || existing.value !== value) kpisChanged++;
      const data = { value, capturedAt: new Date(), runId };
      await tx.dayKpi.upsert({ where: { activityId_date_key: key }, create: { ...key, ...data }, update: data });
    }

    const days = [...new Set([...dto.sales.map((s) => s.date), ...dto.leads.map((l) => l.date), ...kpis.map((k) => k.date), ...queueLeads.map((l) => l.date)])];
    return { salesInserted, leadsChanged, kpisChanged, agentsCreated, days };
  }

  private async notifyRun(
    activity: Activity,
    run: IngestionRun,
    status: Exclude<RunStatus, 'RUNNING'>,
    message: string | null,
    sources: SourceDto[],
    result: (StoreResult & { salesReceived: number; leadsReceived: number }) | null,
  ) {
    const titles = { SUCCESS: 'Point prod mis à jour', PARTIAL: 'Point prod mis à jour partiellement', FAILED: "Échec de l'extraction" };
    const actions = {
      PARTIAL: 'les données des sources en échec manquent. Vérifier si le prochain run les récupère, sinon consulter robot.log.',
      FAILED: 'le point prod n\'a pas été mis à jour. Vérifier la machine du robot et consulter robot.log.',
    };
    const day = result?.days.length ? [...result.days].sort().at(-1)! : null;
    const seconds = Math.round(((run.finishedAt ?? new Date()).getTime() - run.startedAt.getTime()) / 1000);
    await this.mail.notify({
      event: EVENT_BY_STATUS[status],
      activitySlug: activity.slug,
      tone: TONE_BY_STATUS[status],
      subject: `[Point Prod] ${activity.name} : ${titles[status].toLowerCase()}`,
      title: titles[status],
      lead: status === 'SUCCESS' || !message ? `Run #${run.id} terminé${day ? ` pour le ${formatDayFr(day)}` : ''}.` : message,
      action: status === 'SUCCESS' ? undefined : actions[status],
      sources,
      facts: [
        ...(result
          ? ([
              ['Nouvelles ventes', result.salesInserted],
              ['Ventes reçues', result.salesReceived],
              ['Lignes leads', result.leadsReceived],
              ['Agents créés', result.agentsCreated],
            ] as [string, number][])
          : []),
        ['Run', `#${run.id}`],
        ['Durée', seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`],
        ['Machine', run.host ?? '—'],
      ],
      link: day ? `${this.config.webUrl}/activities/${activity.slug}?date=${day}` : `${this.config.webUrl}/runs?activity=${encodeURIComponent(activity.slug)}`,
      linkLabel: day ? 'Ouvrir le point prod' : 'Voir les runs',
    });
  }

  private startRunRecord(activityId: number, dto: IngestDto) {
    return this.prisma.ingestionRun.create({
      data: {
        activityId,
        status: RunStatus.RUNNING,
        trigger: dto.trigger ?? 'manual',
        host: dto.host,
        startedAt: dto.startedAt ? new Date(dto.startedAt) : new Date(),
      },
    });
  }

  private async activity(slug: string): Promise<Activity> {
    const activity = await this.prisma.activity.findUnique({ where: { slug } });
    if (!activity) throw new BadRequestException(`Unknown activity "${slug}"`);
    return activity;
  }
}

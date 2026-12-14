import { Injectable, Logger } from '@nestjs/common';
import { Activity, Prisma } from '@prisma/client';
import { definitionFor } from '../activities/definitions/registry';
import { toDbDate } from '../common/dates';
import { AppConfig } from '../config/app-config';
import { SourceDto } from '../ingest/ingest.dto';
import { PrismaService } from '../prisma/prisma.service';
import { B2bCallRecord } from './b2b-calls-parser';
import { loadB2bDay } from './b2b-day';
import { b2bRowValues, countAgent } from './b2b-matching';
import { B2bSheetsReader } from './b2b-sheets';

const signature = (rows: Pick<B2bCallRecord, 'sourceId' | 'date' | 'opportunityId' | 'accountId' | 'phone' | 'transferIn'>[]) =>
  rows.map((r) => [r.sourceId, r.date, r.opportunityId, r.accountId, r.phone, r.transferIn].join('|')).join('\n');

@Injectable()
export class B2bService {
  private readonly logger = new Logger('B2b');
  constructor(private readonly prisma: PrismaService, private readonly reader: B2bSheetsReader, private readonly config: AppConfig) {}

  /**
   * Called by the ingestion of activities whose definition uses the "b2b" extension (nothing for the others):
   * reads the call log and replaces the stored snapshot. A failed read keeps the previous snapshot.
   * `changed` says whether the sheet differs from what was stored, so the day can be marked as changed.
   */
  async refresh(activity: Pick<Activity, 'id' | 'definition'>, runId: number): Promise<{ source: SourceDto; changed: boolean } | null> {
    if (!definitionFor(activity.definition).extensions?.includes('b2b') || !this.config.b2bCalls.enabled) return null;
    let records: B2bCallRecord[];
    try {
      records = await this.reader.read();
    } catch (error) {
      return { source: { name: 'appels-b2b', status: 'failed', error: (error as Error).message }, changed: false };
    }
    try {
      const changed = await this.importCalls(activity.id, runId, records);
      return { source: { name: 'appels-b2b', status: 'success', rows: records.length }, changed };
    } catch (error) {
      this.logger.warn(`Run #${runId} : appels B2B non enregistrés (${(error as Error).message}), données précédentes conservées`);
      return { source: { name: 'appels-b2b', status: 'failed', error: 'Enregistrement des appels B2B impossible ; données précédentes conservées' }, changed: false };
    }
  }

  /** Replaces the activity's call log in one transaction; returns whether it changed. */
  async importCalls(activityId: number, runId: number, records: B2bCallRecord[], importedAt = new Date()): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.b2bCall.findMany({ where: { activityId }, orderBy: { id: 'asc' }, select: { sourceId: true, date: true, opportunityId: true, accountId: true, phone: true, transferIn: true } });
      const previous = signature(before.map((r) => ({ ...r, date: r.date ? r.date.toISOString().slice(0, 10) : null })));
      await tx.b2bCall.deleteMany({ where: { activityId } });
      const data: Prisma.B2bCallCreateManyInput[] = records.map((r) => ({
        activityId, sourceId: r.sourceId.slice(0, 64), date: r.date ? toDbDate(r.date) : null, expert: r.expert?.slice(0, 191) ?? null, link: r.link,
        opportunityId: r.opportunityId, accountId: r.accountId, phone: r.phone, transferIn: r.transferIn, runId, importedAt,
      }));
      for (let offset = 0; offset < data.length; offset += 500) await tx.b2bCall.createMany({ data: data.slice(offset, offset + 500) });
      return previous !== signature(records);
    }, { timeout: 30_000 });
  }

  /**
   * Every sale of the day with its classification, the sales "non saisies" first, and the day's counts.
   * `teamIds` restricts the sales and the leads to those teams' agents (a team leader's view).
   */
  async day(activityId: number, day: string, teamIds?: number[]) {
    const date = toDbDate(day);
    const agentIds = teamIds ? (await this.prisma.agent.findMany({ where: { teamId: { in: teamIds } }, select: { id: true } })).map((a) => a.id) : undefined;
    const [{ sales, leads, hasCalls }, imported, agents] = await Promise.all([
      loadB2bDay(this.prisma, activityId, date, agentIds),
      this.prisma.b2bCall.aggregate({ where: { activityId }, _max: { importedAt: true }, _count: true }),
      this.prisma.agent.findMany({ where: { team: { activityId } }, select: { id: true, fullName: true, matricule: true } }),
    ]);
    const byId = new Map(agents.map((a) => [a.id, a]));
    const order = { unmatched: 0, transfer: 1, inbound: 2 } as const;
    return {
      date: day,
      callLog: { available: hasCalls, rows: imported._count, importedAt: imported._max.importedAt },
      totals: b2bRowValues(countAgent(leads, sales)),
      sales: [...sales]
        .sort((a, b) => order[a.channel] - order[b.channel] || a.agentName.localeCompare(b.agentName, 'fr') || a.id - b.id)
        .map((s) => ({
          id: s.id, externalId: s.externalId, opportunityName: s.opportunityName, agentName: s.agentName,
          agent: s.agentId ? byId.get(s.agentId) ?? null : null, accountId: s.accountId ?? null, phone: s.phone ?? null,
          stage: s.stage, offer: s.offer, channel: s.channel, matchedBy: s.matchedBy, call: s.call,
        })),
    };
  }
}

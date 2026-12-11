import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Activity, Prisma } from '@prisma/client';
import { definitionFor } from '../activities/definitions/registry';
import { toDbDate } from '../common/dates';
import { AppConfig } from '../config/app-config';
import { SourceDto } from '../ingest/ingest.dto';
import { PrismaService } from '../prisma/prisma.service';
import { DebordementRecord } from './debordement-parser';
import { DebordementSheetsReader } from './debordement-sheets';

interface SourceCounts { sourceAgentEloquant: string; agentEloquant: string | null; answered: number; clientRaw: number | null }
interface MappedAgent { id: number; fullName: string; agentEloquant: string | null; team: { name: string } }
interface Counts { leadsDebordement: number; clientRaw: number; trDebordement: number | null }

export function summarizeDebordement(records: SourceCounts[], agents: MappedAgent[]) {
  const agentsByKey = new Map(agents.filter(a => a.agentEloquant).map(a => [a.agentEloquant!, a]));
  const grouped = new Map<string, { sourceAgentEloquant: string; agentId: number | null; name: string; teamName: string | null } & Counts>();
  const totals: Counts = { leadsDebordement: 0, clientRaw: 0, trDebordement: null };
  for (const record of records) {
    const agent = record.agentEloquant ? agentsByKey.get(record.agentEloquant) : undefined;
    const row = grouped.get(record.sourceAgentEloquant) ?? {
      sourceAgentEloquant: record.sourceAgentEloquant, agentId: agent?.id ?? null,
      name: agent?.fullName ?? record.sourceAgentEloquant, teamName: agent?.team.name ?? null,
      leadsDebordement: 0, clientRaw: 0, trDebordement: null,
    };
    row.leadsDebordement += record.answered;
    row.clientRaw += record.clientRaw ?? 0;
    grouped.set(record.sourceAgentEloquant, row);
    totals.leadsDebordement += record.answered;
    totals.clientRaw += record.clientRaw ?? 0;
  }
  const ratio = (clients: number, leads: number) => leads > 0 ? clients / leads : null;
  totals.trDebordement = ratio(totals.clientRaw, totals.leadsDebordement);
  const rows = [...grouped.values()].map(row => ({ ...row, trDebordement: ratio(row.clientRaw, row.leadsDebordement) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return { totals, rows, unmatchedAgents: rows.filter(row => row.agentId === null).length };
}

@Injectable()
export class DebordementService {
  private readonly logger = new Logger('Debordement');
  constructor(private readonly prisma: PrismaService, private readonly reader: DebordementSheetsReader, private readonly config: AppConfig) {}

  /** Called only by backend ingestion, after original data storage and before its state email; nothing for activities without the extension. */
  async refresh(activity: Pick<Activity, 'id' | 'definition'>, runId: number): Promise<SourceDto | null> {
    if (!definitionFor(activity.definition).extensions?.includes('debordement') || !this.config.debordement.enabled) return null;
    const capturedAt = new Date();
    let records: DebordementRecord[];
    try {
      records = await this.reader.read();
    } catch (error) {
      return { name: 'debordement', status: 'failed', error: (error as Error).message };
    }
    try {
      await this.importRows(activity.id, runId, records, capturedAt);
      return { name: 'debordement', status: 'success', rows: records.length };
    } catch {
      this.logger.warn(`Run #${runId} : import Débordement non enregistré, données précédentes conservées`);
      return { name: 'debordement', status: 'failed', error: 'Enregistrement Débordement impossible ; données précédentes conservées' };
    }
  }

  /** Replace represented days only. A failed transaction cannot erase the previous snapshot. */
  async importRows(activityId: number, runId: number, records: DebordementRecord[], capturedAt = new Date()) {
    if (!records.length) throw new BadRequestException('Empty Debordement snapshot');
    const dates = [...new Set(records.map(row => row.date))].map(toDbDate);
    return this.prisma.$transaction(async tx => {
      const newer = await tx.debordementData.findFirst({ where: { activityId, date: { in: dates }, importedAt: { gt: capturedAt } }, select: { id: true } });
      if (newer) return { count: 0 };
      const agents = await tx.agent.findMany({ where: { team: { activityId }, agentEloquant: { not: null } }, select: { agentEloquant: true } });
      const known = new Set(agents.map(agent => agent.agentEloquant!));
      const data = records.map(row => ({
        activityId, date: toDbDate(row.date), firstDayOfWeek: row.firstDayOfWeek ? toDbDate(row.firstDayOfWeek) : null,
        firstQueue: row.firstQueue, agentTeam: row.agentTeam, assignmentSite: row.assignmentSite,
        sourceAgentEloquant: row.agentEloquant, agentEloquant: known.has(row.agentEloquant) ? row.agentEloquant : null,
        pp: row.pp, answered: row.answered, clientRaw: row.clientRaw, completed: row.completed, runId, importedAt: capturedAt,
      }));
      await tx.debordementData.deleteMany({ where: { activityId, date: { in: dates } } });
      let count = 0;
      for (let offset = 0; offset < data.length; offset += 500) count += (await tx.debordementData.createMany({ data: data.slice(offset, offset + 500) })).count;
      return { count };
    }, { timeout: 30_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async summary(activityId: number, day: string) {
    const [records, agents] = await Promise.all([
      this.prisma.debordementData.findMany({ where: { activityId, date: toDbDate(day) }, select: { sourceAgentEloquant: true, agentEloquant: true, answered: true, clientRaw: true, importedAt: true } }),
      this.prisma.agent.findMany({ where: { team: { activityId }, agentEloquant: { not: null } }, select: { id: true, fullName: true, agentEloquant: true, team: { select: { name: true } } } }),
    ]);
    const importedAt = records.length ? new Date(Math.max(...records.map(record => record.importedAt.getTime()))) : null;
    return { date: day, available: records.length > 0, importedAt, ...summarizeDebordement(records, agents) };
  }

  /** Mapping access exposes identities only; the counts come from summary(). */
  async mappings(activityId: number) {
    const [agents, source] = await Promise.all([
      this.prisma.agent.findMany({ where: { team: { activityId } }, select: { id: true, fullName: true, matricule: true, agentEloquant: true, status: true, deletedAt: true, team: { select: { id: true, name: true } } }, orderBy: { fullName: 'asc' } }),
      this.prisma.debordementData.findMany({ where: { activityId }, distinct: ['sourceAgentEloquant'], select: { sourceAgentEloquant: true }, orderBy: { sourceAgentEloquant: 'asc' } }),
    ]);
    return { agents, sourceIdentifiers: source.map(row => row.sourceAgentEloquant) };
  }

  async setIdentifier(activityId: number, agentId: number, value: string | null) {
    return this.mappingTransaction(tx => this.assignInTransaction(tx, activityId, agentId, value));
  }

  /** All mapping entry points use the same isolation and retry policy, including structured forms. */
  async mappingTransaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(operation, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10_000 });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
          if (error.code === 'P2002') throw new BadRequestException('Cet identifiant Eloquant est déjà associé à un autre agent');
          if (error.code === 'P2034') {
            if (attempt < 2) continue;
            throw new ConflictException('Une modification simultanée a eu lieu. Veuillez réessayer.');
          }
        }
        throw error;
      }
    }
  }

  /** Shared by structured agent create/edit and the dedicated ADMIN/SUPERADMIN mapping endpoint. */
  async assignInTransaction(tx: Prisma.TransactionClient, activityId: number, agentId: number, value: string | null) {
    if (value !== null && typeof value !== 'string') throw new BadRequestException('Invalid Eloquant identifier');
    const alias = value?.trim().toLowerCase() || null;
    if (alias && alias.length > 191) throw new BadRequestException('Identifiant Eloquant trop long (191 caractères maximum)');
    const agent = await tx.agent.findFirst({ where: { id: agentId, team: { activityId } } });
    if (!agent) throw new NotFoundException('Agent not found in this activity');
    if (alias) {
      const owner = await tx.agent.findUnique({ where: { agentEloquant: alias }, select: { id: true } });
      if (owner && owner.id !== agentId) throw new BadRequestException('Cet identifiant Eloquant est déjà associé à un autre agent');
    }
    if (agent.agentEloquant !== alias) {
      if (agent.agentEloquant) await tx.debordementData.updateMany({ where: { agentEloquant: agent.agentEloquant }, data: { agentEloquant: null } });
      await tx.agent.update({ where: { id: agentId }, data: { agentEloquant: alias } });
    }
    if (alias) await tx.debordementData.updateMany({ where: { activityId, sourceAgentEloquant: alias }, data: { agentEloquant: alias } });
    return { id: agentId, agentEloquant: alias };
  }
}

import { PrismaService } from '../prisma/prisma.service';
import { fromDbDate } from '../common/dates';
import { B2bChannel, CallIndex, MatchedBy, SaleRef } from './b2b-matching';

export interface ClassifiedSale extends SaleRef {
  id: number;
  agentId: number | null;
  agentName: string;
  opportunityName: string;
  stage: string | null;
  offer: string | null;
  channel: B2bChannel;
  matchedBy: MatchedBy | null;
  /** The call of the sheet it was matched to. */
  call: { sourceId: string; date: string | null; expert: string | null; transferIn: boolean | null } | null;
}

/**
 * The day's B2B sales (not removed by an admin), each classified against the stored call log, and the queue
 * leads. `agentIds` restricts both to the agents of a point prod; omitted, the whole activity.
 */
export async function loadB2bDay(prisma: PrismaService, activityId: number, date: Date, agentIds?: number[]) {
  const agentFilter = agentIds ? { agentId: { in: agentIds } } : {};
  const [sales, leads, calls] = await Promise.all([
    prisma.sale.findMany({
      where: { activityId, saleDate: date, removedAt: null, ...agentFilter },
      select: { id: true, agentId: true, agentName: true, externalId: true, accountId: true, phone: true, opportunityName: true, stage: true, offer: true, saleDate: true },
      orderBy: { id: 'asc' },
    }),
    prisma.queueLeadStat.findMany({ where: { activityId, date, ...agentFilter }, select: { agentId: true, queue: true, leads: true } }),
    prisma.b2bCall.findMany({
      where: { activityId },
      select: { id: true, sourceId: true, date: true, expert: true, opportunityId: true, accountId: true, phone: true, transferIn: true },
      orderBy: { id: 'asc' },
    }),
  ]);
  const index = new CallIndex(calls.map((c) => ({ ...c, date: c.date ? fromDbDate(c.date) : null })));
  const experts = new Map(calls.map((c) => [c.sourceId, c.expert]));
  const classified: ClassifiedSale[] = sales.map((sale) => {
    const ref = { externalId: sale.externalId, accountId: sale.accountId, phone: sale.phone, date: fromDbDate(sale.saleDate) };
    const match = index.match(ref);
    return {
      ...ref,
      id: sale.id, agentId: sale.agentId, agentName: sale.agentName, opportunityName: sale.opportunityName, stage: sale.stage, offer: sale.offer,
      channel: match.channel, matchedBy: match.by,
      call: match.call && { sourceId: match.call.sourceId, date: match.call.date, expert: experts.get(match.call.sourceId) ?? null, transferIn: match.call.transferIn },
    };
  });
  return { sales: classified, leads, hasCalls: calls.length > 0 };
}

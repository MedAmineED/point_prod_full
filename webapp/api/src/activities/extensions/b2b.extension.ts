import { RowValues } from '../definitions/activity-definition';
import { loadB2bDay } from '../../b2b/b2b-day';
import { b2bRowValues, countAgent, sumCounts } from '../../b2b/b2b-matching';
import { ActivityExtension } from './activity-extension';

// B2B: every value of the row comes from here (the b2b definition only declares the columns).
// Leads per Diabolocom queue and sales classified with the agents' call log; see b2b/b2b-matching.ts.

/** Row keys kept for the calculations but shown nowhere: the public page drops them too (the client counts are columns of the definition). */
const PRIVATE_KEYS = ['nonSaisies'];

export const b2bExtension: ActivityExtension = {
  key: 'b2b',
  columns: [],
  kpis: [],
  privateRowKeys: PRIVATE_KEYS,

  async computeDay({ prisma, activity, date, agents }) {
    const day = await loadB2bDay(prisma, activity.id, date, agents.map((a) => a.id));
    const rows = new Map<number, RowValues>(agents.map((agent) => {
      const counts = countAgent(day.leads.filter((l) => l.agentId === agent.id), day.sales.filter((s) => s.agentId === agent.id));
      return [agent.id, b2bRowValues(counts)];
    }));
    return { rows, totals: b2bRowValues(sumCounts([...rows.values()])) };
  },

  teamTotals(rows): RowValues {
    return b2bRowValues(sumCounts(rows));
  },

  async storedKpis() {
    return [];
  },
};

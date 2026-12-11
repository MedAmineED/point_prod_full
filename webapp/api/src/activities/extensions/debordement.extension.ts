import { RowValues } from '../definitions/activity-definition';
import { ActivityExtension } from './activity-extension';

// Débordement: overflow calls answered by the agents, imported from a Google Sheet extract
// (see debordement/). Source rows are matched to agents through their Eloquant identifier.

interface Counts { answered: number; clients: number }

const tr = (counts: Counts) => (counts.answered > 0 ? counts.clients / counts.answered : null);

export const debordementExtension: ActivityExtension = {
  key: 'debordement',
  columns: [
    { key: 'answeredDebordement', label: 'lead_debordement', format: 'int', tone: 'teal', tableOnly: true, hint: 'Appels répondus Débordement (answered)' },
    { key: 'trDebordement', label: 'TR Débordement', format: 'percent', tone: 'green', tableOnly: true, hint: 'client_raw / answered' },
  ],
  // No thresholds: the ratio is shown without a level.
  kpis: [{ key: 'TR_DEBORDEMENT', label: 'TR_debordement', hint: 'client_raw / answered', source: 'Débordement', decimals: 1, levels: [] }],
  privateRowKeys: ['clientRawDebordement'],

  async computeDay({ prisma, activity, date, agents, teamIds }) {
    const source = await prisma.debordementData.findMany({
      where: { activityId: activity.id, date, ...(teamIds ? { agentEloquant: { in: agents.flatMap((a) => (a.agentEloquant ? [a.agentEloquant] : [])) } } : {}) },
      select: { agentEloquant: true, answered: true, clientRaw: true },
    });
    const byIdentifier = new Map<string, Counts>();
    for (const row of source) {
      if (!row.agentEloquant) continue;
      const counts = byIdentifier.get(row.agentEloquant) ?? { answered: 0, clients: 0 };
      counts.answered += row.answered;
      counts.clients += row.clientRaw ?? 0;
      byIdentifier.set(row.agentEloquant, counts);
    }
    const rows = new Map<number, RowValues>(agents.map((agent) => {
      const counts = agent.agentEloquant ? byIdentifier.get(agent.agentEloquant) : undefined;
      return [agent.id, { answeredDebordement: counts?.answered ?? null, clientRawDebordement: counts?.clients ?? null, trDebordement: counts ? tr(counts) : null }];
    }));
    // Totals include the source rows of agents not mapped yet: the activity answered them all the same.
    const all: Counts = { answered: source.reduce((n, row) => n + row.answered, 0), clients: source.reduce((n, row) => n + (row.clientRaw ?? 0), 0) };
    return { rows, totals: { answeredDebordement: source.length ? all.answered : null, trDebordement: tr(all) } };
  },

  teamTotals(rows): RowValues {
    if (!rows.some((row) => 'answeredDebordement' in row)) return {};
    const available = rows.some((row) => row.answeredDebordement !== null && row.answeredDebordement !== undefined);
    const counts: Counts = { answered: rows.reduce((n, row) => n + (Number(row.answeredDebordement) || 0), 0), clients: rows.reduce((n, row) => n + (Number(row.clientRawDebordement) || 0), 0) };
    return { answeredDebordement: available ? counts.answered : null, trDebordement: tr(counts) };
  },

  async storedKpis(prisma, activity, date) {
    const source = await prisma.debordementData.aggregate({ where: { activityId: activity.id, date }, _sum: { answered: true, clientRaw: true }, _max: { importedAt: true } });
    const counts: Counts = { answered: source._sum.answered ?? 0, clients: source._sum.clientRaw ?? 0 };
    return [{ key: 'TR_DEBORDEMENT', value: tr(counts), capturedAt: source._max.importedAt }];
  },
};

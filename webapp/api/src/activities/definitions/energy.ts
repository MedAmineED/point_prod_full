import { ActivityDefinition } from './activity-definition';
import { distinctClients, grafanaKpis, percentLevels, ratio, standardColumns, standardTotals, trDerived } from './helpers';

// Business rules of the Energy point prod (energy contracts and carbon compensation).
export const ENERGY_RULES = {
  /** A sale is a carbon compensation (CC) when its opportunity name matches this. */
  ccPattern: /COMP/i,
};

const isCC = (name: string) => ENERGY_RULES.ccPattern.test(name);
const trLevels = percentLevels(15, 10);

export const energy: ActivityDefinition = {
  slug: 'energy',
  label: 'Énergie : Lead, Vente, Client, CC, TR, TR_CC',
  columns: [
    ...standardColumns({
      venteHint: 'Ventes énergie hors compensation carbone',
      own: [{ key: 'cc', label: 'CC', format: 'int', tone: 'plum', hint: 'Compensation carbone : le nom de l’opportunité contient COMP', emailSummary: true }],
      trLevels,
    }),
    // Share of the clients who also took a carbon compensation; same bands as the TR, on the exact ratio.
    { key: 'trCc', label: 'TR_CC', format: 'percent', tone: 'plum', hint: 'Taux de compensation carbone = CC / Client', emailSummary: true, levels: trLevels },
  ],
  // Exact boundaries: 9.99 % stays bad, 85 % stays bad for the QoS.
  kpis: grafanaKpis('Conquest Energy, NCC - Tunis,', { trLevels, qosLevels: percentLevels(90, 85, { warnExclusive: true }), thresholdMode: 'ratio' }),

  // CC is computed from the stored opportunity name; the cybersecurity flag keeps its original meaning.
  classifySale: () => ({ isCyber: false }),
  describeSale: (sale) => (isCC(sale.opportunityName) ? 'CC' : sale.recordType ?? '—'),

  computeRow({ sales, leads }) {
    const cc = sales.filter((s) => isCC(s.opportunityName)).length;
    const client = distinctClients(sales);
    return { lead: leads, vente: sales.length - cc, client, cc, tr: ratio(client, leads), trCc: ratio(cc, client) };
  },
  // A corrected Client or Lead moves both rates.
  computeDerived: (row) => ({ ...trDerived(row), trCc: ratio(Number(row.cc) || 0, Number(row.client) || 0) }),
  computeTotals(rows) {
    const totals = standardTotals(rows, ['lead', 'vente', 'client', 'cc']);
    return { ...totals, trCc: ratio(Number(totals.cc) || 0, Number(totals.client) || 0) };
  },
};

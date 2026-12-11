import { ActivityDefinition } from './activity-definition';
import { distinctClients, grafanaKpis, percentLevels, ratio, standardColumns, standardTotals, trDerived } from './helpers';

// Business rules of the Telco point prod (Box, Mobile, Cybersécurité).
export const TELCO_RULES = {
  /** A sale is a cybersecurity sale when its opportunity name matches this. */
  cyberPattern: /cyber/i,
};

const trLevels = percentLevels(7, 5);

export const telco: ActivityDefinition = {
  slug: 'telco',
  label: 'Telco : Lead, Vente, Client, Cybersécurité, TR',
  extensions: ['debordement'],
  columns: standardColumns({
    venteHint: 'Ventes hors cybersécurité',
    own: [{ key: 'cyber', label: 'Cybersécurité', shortLabel: 'Cyber', format: 'int', tone: 'plum', hint: 'Ventes dont le nom contient « cyber »' }],
    trLevels,
  }),
  // Grafana rounds to the whole percent before comparing, so the thresholds do too.
  kpis: grafanaKpis('Conquest Box (ligne Global)', { trLevels, qosLevels: percentLevels(90, 86) }),

  classifySale: (sale) => ({ isCyber: TELCO_RULES.cyberPattern.test(sale.opportunityName) }),
  describeSale: (sale) => (sale.isCyber ? 'Cybersécurité' : sale.recordType ?? '—'),

  computeRow({ sales, leads }) {
    const cyber = sales.filter((s) => s.isCyber).length;
    const client = distinctClients(sales);
    return { lead: leads, vente: sales.length - cyber, client, cyber, tr: ratio(client, leads) };
  },
  computeDerived: trDerived,
  computeTotals: (rows) => standardTotals(rows, ['lead', 'vente', 'client', 'cyber']),
};

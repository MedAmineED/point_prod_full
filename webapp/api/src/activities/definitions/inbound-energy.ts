import { ActivityDefinition, ColumnDef, ColumnTone, KpiDef, PercentLevel, RowValues, StoredSale } from './activity-definition';
import { distinctClients, percentLevels, ratio, sum } from './helpers';

// Business rules of the Inbound Energy point prod (team IVR1, NCC - Tunis).
// No Vente column: Client counts the opportunities that are none of the four products below, which are
// counted from the Salesforce column "Type d'enregistrement de l'opportunité".
// `trLevels`: colour bands of the product's TR (product / Client), as in the team's sheet; none = no colour.
export const INBOUND_ENERGY_PRODUCTS: { key: string; label: string; recordType: RegExp; tone: ColumnTone; hint: string; trLevels?: PercentLevel[] }[] = [
  { key: 'cc', label: 'CC', recordType: /compensation\s+carbone/i, tone: 'plum', hint: 'Opportunités « Compensation Carbone »', trLevels: [{ minPercent: 33, level: 'good' }, { level: 'bad' }] },
  { key: 'hs', label: 'HS', recordType: /assurance\s+affinitaire/i, tone: 'gold', hint: 'Opportunités « Assurance Affinitaire »', trLevels: [{ minPercent: 30, level: 'good' }, { level: 'bad' }] },
  { key: 'voltalis', label: 'Voltalis', recordType: /thermostat/i, tone: 'slate', hint: 'Opportunités « Thermostat »' },
  { key: 'proxy', label: 'Proxy', recordType: /maintenance\s+habitation/i, tone: 'teal', hint: 'Opportunités « Maintenance Habitation »' },
];

/** The product key of a sale, from its record type, or null (e.g. an energy opportunity). */
export const productOf = (recordType?: string | null) =>
  INBOUND_ENERGY_PRODUCTS.find((p) => p.recordType.test(recordType ?? ''))?.key ?? null;

const trKey = (key: string) => `tr${key[0].toUpperCase()}${key.slice(1)}`;

// TR (Client / Lead), on the exact ratio: 25 % good, 20 % warn, below bad. The Grafana TR cards use the same bands.
const trLevels = percentLevels(25, 20);
const grafanaTrLevels: KpiDef['levels'] = trLevels;

const columns: ColumnDef[] = [
  { key: 'name', label: 'Nom & Prénom', format: 'text' },
  { key: 'lead', label: 'Lead', format: 'int', tone: 'teal', hint: 'Appels entrants (Diabolocom)', editable: true, emailSummary: true },
  { key: 'client', label: 'Client', format: 'int', tone: 'indigo', hint: 'Clients distincts (même téléphone = un client), hors CC, HS, Voltalis et Proxy', editable: true, emailSummary: true },
  ...INBOUND_ENERGY_PRODUCTS.map<ColumnDef>((p) => ({ key: p.key, label: p.label, format: 'int', tone: p.tone, hint: p.hint, editable: true, emailSummary: true })),
  { key: 'tr', label: 'TR', format: 'percent', decimals: 2, tone: 'green', hint: 'Taux de transformation = Client / Lead', primary: true, emailSummary: true, levels: trLevels },
  ...INBOUND_ENERGY_PRODUCTS.map<ColumnDef>((p) => ({
    key: trKey(p.key), label: `% ${p.label}`, format: 'percent', decimals: 2, tone: p.tone, hint: `${p.label} / Client`, emailSummary: true, ...(p.trLevels ? { levels: p.trLevels } : {}),
  })),
];

/** TR = Client / Lead and each product's TR = product / Client, from the row's counts. */
function derived(row: RowValues): RowValues {
  const client = Number(row.client) || 0;
  return {
    tr: ratio(client, Number(row.lead) || 0),
    ...Object.fromEntries(INBOUND_ENERGY_PRODUCTS.map((p) => [trKey(p.key), ratio(Number(row[p.key]) || 0, client)])),
  };
}

const describe = (sale: StoredSale) => {
  const product = INBOUND_ENERGY_PRODUCTS.find((p) => p.key === productOf(sale.recordType));
  return product ? product.label : sale.recordType ?? '—';
};

export const inboundEnergy: ActivityDefinition = {
  slug: 'inbound-energy',
  label: 'Inbound Energy : Lead, Client, CC, HS, Voltalis, Proxy, TR et TR par produit',
  columns,
  kpis: [
    { key: 'TR_GRAFANA', label: 'TR_GRAFANA Global', hint: 'TR Ops Global de Inbound Energy sur le tableau Grafana', source: 'Grafana', decimals: 2, thresholdMode: 'ratio', levels: grafanaTrLevels },
    { key: 'TR_GRAFANA_SITE', label: 'TR NCC - Tunis', hint: 'TR Ops NCC - Tunis de Inbound Energy sur le tableau Grafana', source: 'Grafana', decimals: 2, thresholdMode: 'ratio', levels: grafanaTrLevels },
    { key: 'QOS_GRAFANA', label: 'QoS Global', hint: 'QoS Global de Inbound Energy sur le tableau Grafana', source: 'Grafana', decimals: 2, thresholdMode: 'ratio', levels: percentLevels(90, 85, { warnExclusive: true }) },
  ],

  classifySale: () => ({ isCyber: false }),
  describeSale: describe,

  computeRow({ sales, leads }) {
    const counts = Object.fromEntries(INBOUND_ENERGY_PRODUCTS.map((p) => [p.key, sales.filter((s) => productOf(s.recordType) === p.key).length]));
    // A product sale (CC, HS, Voltalis, Proxy) counts in its own column only, never as a client (asked on 26 November).
    const row: RowValues = { lead: leads, client: distinctClients(sales.filter((s) => productOf(s.recordType) === null)), ...counts };
    return { ...row, ...derived(row) };
  },
  computeDerived: derived,
  computeTotals(rows) {
    const totals: RowValues = Object.fromEntries(['lead', 'client', ...INBOUND_ENERGY_PRODUCTS.map((p) => p.key)].map((key) => [key, sum(rows, key)]));
    return { ...totals, ...derived(totals) };
  },
};

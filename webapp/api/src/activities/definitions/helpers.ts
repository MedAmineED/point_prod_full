import { ColumnDef, KpiDef, PercentLevel, RowValues, SaleInput } from './activity-definition';

// What every point prod definition shares: a definition only states what differs
// (its own columns, thresholds, sale kinds and extensions).

/** Digits only, with a French international prefix turned into the leading 0. */
export const normalizePhone = (phone?: string | null) => (phone ?? '').replace(/\D/g, '').replace(/^(00|\+)?33/, '0');

/** a / b, or null (shown as "no data") when there is nothing to divide by. */
export const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

export const sum = (rows: RowValues[], key: string) => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);

/** Sales with the same phone number belong to the same client; a sale without one is its own client. */
export const distinctClients = (sales: Pick<SaleInput, 'externalId' | 'phone'>[]) =>
  new Set(sales.map((s) => normalizePhone(s.phone) || `sale:${s.externalId}`)).size;

/** Good from `good` %, warn from `warn` %, bad below; warnExclusive leaves the exact warn bound in bad. */
export const percentLevels = (good: number, warn: number, options: { warnExclusive?: boolean } = {}): KpiDef['levels'] => [
  { minPercent: good, level: 'good' },
  { minPercent: warn, level: 'warn', ...(options.warnExclusive ? { minExclusive: true } : {}) },
  { level: 'bad' },
];

/** Name, Lead, Vente, Client, then the activity's own columns, then the TR that ranks the agents. */
export const standardColumns = (options: { venteHint: string; own: ColumnDef[]; trLevels: PercentLevel[] }): ColumnDef[] => [
  { key: 'name', label: 'Nom & Prénom', format: 'text' },
  { key: 'lead', label: 'Lead', format: 'int', tone: 'teal', hint: 'Appels entrants (Diabolocom)', editable: true, emailSummary: true },
  { key: 'vente', label: 'Vente', format: 'int', tone: 'gold', hint: options.venteHint, editable: true, emailSummary: true },
  { key: 'client', label: 'Client', format: 'int', tone: 'indigo', hint: 'Clients distincts (même téléphone = un client)', editable: true, emailSummary: true },
  ...options.own,
  { key: 'tr', label: 'TR', format: 'percent', tone: 'green', hint: 'Taux de transformation = Client / Lead', primary: true, emailSummary: true, levels: options.trLevels },
];

/** The two indicators read on the Grafana board of `scope` (e.g. "Conquest Box (ligne Global)"). */
export const grafanaKpis = (scope: string, options: { trLevels: KpiDef['levels']; qosLevels: KpiDef['levels']; thresholdMode?: KpiDef['thresholdMode'] }): KpiDef[] => [
  { key: 'TR_GRAFANA', label: 'TR_GRAFANA', hint: `TR Ops de ${scope} sur le tableau Grafana`, source: 'Grafana', thresholdMode: options.thresholdMode, levels: options.trLevels },
  { key: 'QOS_GRAFANA', label: 'QoS', hint: `QoS de ${scope} sur le tableau Grafana`, source: 'Grafana', thresholdMode: options.thresholdMode, levels: options.qosLevels },
];

/** TR = Client / Lead, computed again after a correction. */
export const trDerived = (row: RowValues): RowValues => ({ tr: ratio(Number(row.client) || 0, Number(row.lead) || 0) });

/** Sums of the given columns, with the TR of the sums (never a mean of the rows' rates). */
export function standardTotals(rows: RowValues[], keys: string[]): RowValues {
  const totals: RowValues = Object.fromEntries(keys.map((key) => [key, sum(rows, key)]));
  return { ...totals, tr: ratio(Number(totals.client) || 0, Number(totals.lead) || 0) };
}

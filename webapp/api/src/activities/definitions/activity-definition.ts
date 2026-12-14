// An activity definition describes how its point prod is computed and displayed.
// The dashboard renders columns generically, so a new activity only needs a new definition.

export type ColumnFormat = 'text' | 'int' | 'percent';

/** Color family of an indicator in the dashboard (tally, column, bars, chart). */
export type ColumnTone = 'teal' | 'gold' | 'indigo' | 'plum' | 'green' | 'slate';

export interface ColumnDef {
  key: string;
  label: string;
  /** For narrow tables such as the email's. */
  shortLabel?: string;
  format: ColumnFormat;
  /** Decimals of a percent column ("27,6 %" with 1, the default; "27,60 %" with 2). */
  decimals?: number;
  hint?: string;
  tone?: ColumnTone;
  /** Column that ranks the agents: "top performers" highlight, ranks and default sort. */
  primary?: boolean;
  /** Admins can correct this value by hand for an agent's day. */
  editable?: boolean;
  /** Its total is shown at the top of the point prod email. */
  emailSummary?: boolean;
  /** Additional agent-table columns that do not create extra summary cards. */
  tableOnly?: boolean;
  /** Heading shared by a run of related columns, shown over them in the email's table ("Leads", "Clients"). */
  group?: string;
  levels?: PercentLevel[];
}

export interface SaleInput {
  externalId: string;
  opportunityName: string;
  recordType?: string | null;
  phone?: string | null;
}

export interface AgentDay {
  sales: (SaleInput & { isCyber: boolean })[];
  leads: number;
}

export type KpiLevel = 'good' | 'warn' | 'bad';

export interface PercentLevel {
  minPercent?: number;
  level: KpiLevel;
}

/**
 * An indicator of the whole activity for a day, read from an outside source rather than computed
 * from the agents' rows. Values are ratios; thresholdMode selects exact or whole-percent comparisons.
 */
export interface KpiDef {
  key: string;
  label: string;
  hint?: string;
  /** Where the value is read from, shown next to it (e.g. "Grafana", "Débordement"). */
  source: string;
  /** Decimals of the percentage displayed; 0 (the default) shows whole percents. */
  decimals?: number;
  /** Use exact ratios for thresholds instead of the rounded whole percent displayed. */
  thresholdMode?: 'ratio';
  /** First match wins, so order from the highest minimum; the entry without a minimum is the fallback. */
  levels: (PercentLevel & { /** Exclude the exact lower bound from this KPI band. */ minExclusive?: boolean })[];
}

export const kpiPercent = (value: number) => Math.round(value * 100);

export function kpiLevel(kpi: KpiDef, value: number | null): KpiLevel | null {
  if (value === null) return null;
  const observed = kpi.thresholdMode === 'ratio' ? value : kpiPercent(value);
  return kpi.levels.find((level) => {
    if (level.minPercent === undefined) return true;
    const minimum = kpi.thresholdMode === 'ratio' ? level.minPercent / 100 : level.minPercent;
    return level.minExclusive ? observed > minimum : observed >= minimum;
  })?.level ?? null;
}

/** Agent TR thresholds use the actual ratio, without rounding across a boundary. */
export function columnLevel(value: unknown, column: Pick<ColumnDef, 'levels'>): KpiLevel | null {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return null;
  return column.levels?.find(level => level.minPercent === undefined || Number(value) >= level.minPercent / 100)?.level ?? null;
}

export type RowValues = Record<string, number | string | null>;

export type CorrectionValues = Record<string, number>;

/** An agent's row once the admin's corrections replace the computed values. */
export function applyCorrection(definition: ActivityDefinition, row: RowValues, values?: CorrectionValues): RowValues {
  if (!values) return row;
  const corrected = { ...row, ...values };
  return { ...corrected, ...definition.computeDerived(corrected) };
}

/** What the sales list shows about a sale: its stored fields plus the tags set at ingestion. */
export type StoredSale = Pick<SaleInput, 'opportunityName'> & { recordType: string | null; isCyber: boolean };

export interface ActivityDefinition {
  /** Stored on the activity. */
  slug: string;
  /** Shown when an admin picks the calculation of a new activity. */
  label: string;
  /** Extra sources merged into the point prod, by key (see activities/extensions/registry.ts). */
  extensions?: string[];
  columns: ColumnDef[];
  /** Indicators the robot sends for the whole activity; extensions bring their own. */
  kpis?: KpiDef[];
  /** Tags set on a sale when it is ingested (stored, so reclassifying needs a re-ingest). */
  classifySale(sale: SaleInput): { isCyber: boolean };
  /** The kind of a sale as the sales list names it (record type, or what the tags say). */
  describeSale(sale: StoredSale): string;
  /** Values of one agent's row (without the name column). */
  computeRow(day: AgentDay): RowValues;
  /** Values calculated from other columns, computed again after a correction. */
  computeDerived(row: RowValues): RowValues;
  /** Values of the totals row, from the agents' rows. */
  computeTotals(rows: RowValues[]): RowValues;
}

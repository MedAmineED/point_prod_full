import { Activity, Agent } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ColumnDef, KpiDef, RowValues } from '../definitions/activity-definition';

// An extension is an extra source of figures that a definition opts into (`extensions: ['...']`).
// The point prod only loops over the extensions of a definition: it never knows which activity uses which.

export interface ExtensionDay {
  prisma: PrismaService;
  activity: Pick<Activity, 'id'>;
  /** The day as stored in the database. */
  date: Date;
  /** The agents of the point prod, in its order. */
  agents: Pick<Agent, 'id' | 'agentEloquant'>[];
  /** Teams the point prod is restricted to; undefined for the whole activity. */
  teamIds?: number[];
}

export interface ExtensionDayValues {
  /** Extra values of each agent's row, by agent id (absent agents get nothing). */
  rows: Map<number, RowValues>;
  /** Extra values of the totals row of the whole point prod. */
  totals: RowValues;
}

/** A KPI value as stored for a day (and frozen into the snapshot when publishing). */
export interface StoredKpiValue {
  key: string;
  value: number | null;
  capturedAt: Date | string | null;
  /** Set when an admin typed the value: it wins over the source's until they give it back. */
  manual?: { by: string | null; at: Date | string } | null;
}

export interface ActivityExtension {
  /** What a definition lists in `extensions`. */
  key: string;
  /** Agent-table columns appended to the definition's (usually tableOnly). */
  columns: ColumnDef[];
  /** Activity-wide indicators appended to the definition's. */
  kpis: KpiDef[];
  /** Row keys kept for the calculations but hidden from the public point prod. */
  privateRowKeys: string[];
  /** Its values for one day: per agent and for the whole point prod. */
  computeDay(input: ExtensionDay): Promise<ExtensionDayValues>;
  /** Totals of a team, from its agents' rows (also on snapshots, hence computed from row values). */
  teamTotals(rows: RowValues[]): RowValues;
  /** Current values of its KPIs for a day. */
  storedKpis(prisma: PrismaService, activity: Pick<Activity, 'id'>, date: Date): Promise<StoredKpiValue[]>;
}

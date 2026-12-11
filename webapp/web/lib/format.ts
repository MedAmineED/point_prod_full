import type { Column, Role, RunStatus } from './types';

const int = new Intl.NumberFormat('fr-FR');

export function columnLevel(value: unknown, column: Pick<Column, 'levels'>): 'good' | 'warn' | 'bad' | 'none' | null {
  if (!column.levels) return null;
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return 'none';
  return column.levels?.find(level => level.minPercent === undefined || Number(value) >= level.minPercent / 100)?.level ?? null;
}

export function formatValue(value: unknown, column: Pick<Column, 'format' | 'decimals'>): string {
  if (value === null || value === undefined || value === '') return '—';
  if (column.format === 'percent') return `${(Number(value) * 100).toFixed(column.decimals ?? 1).replace('.', ',')}\u202f%`;
  if (column.format === 'int') return int.format(Number(value));
  return String(value);
}

/** Indicators shown as cards and list totals (the agent name and table-only columns are not). */
export const indicatorColumns = <C extends Pick<Column, 'format' | 'tableOnly'>>(columns: C[]) =>
  columns.filter((c) => c.format !== 'text' && !c.tableOnly);

/** Most indicators a row of cards holds; an activity with more (Inbound Energy: 11) gets the wide layouts.
 *  Telco (5) and Energy (6) stay below it. */
export const MAX_ROW_INDICATORS = 8;
export const isWideActivity = (columns: Pick<Column, 'format' | 'tableOnly'>[]) => indicatorColumns(columns).length > MAX_ROW_INDICATORS;

const parseDay = (day: string) => new Date(`${day}T12:00:00Z`);

export const dayLong = (day: string) =>
  new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(parseDay(day));

export const dayShort = (day: string) =>
  new Intl.DateTimeFormat('fr-FR', { weekday: 'short', timeZone: 'UTC' }).format(parseDay(day)).replace('.', '');

export const dayNumber = (day: string) => String(parseDay(day).getUTCDate());

export function timeOf(iso: string | null) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

export function dateTime(iso: string | null) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

export function ago(iso: string | null, now = Date.now()) {
  if (!iso) return 'jamais';
  const minutes = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours} h ${String(minutes % 60).padStart(2, '0')}`;
  return `le ${dateTime(iso)}`;
}

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Owner',
  SUPERADMIN: 'Superadmin',
  ADMIN: 'Admin',
  RESPONSABLE: 'Responsable',
};

export const RUN_LABEL: Record<RunStatus, string> = {
  RUNNING: 'En cours',
  SUCCESS: 'Réussi',
  PARTIAL: 'Partiel',
  FAILED: 'Échec',
};

export function todayIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date());
}

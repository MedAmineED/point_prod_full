'use client';

import { useState } from 'react';
import { ago, columnLevel, dayLong, dayNumber, dayShort, formatValue, indicatorColumns, MAX_ROW_INDICATORS } from '@/lib/format';
import type { Column, HistoryDay, Kpi, Values } from '@/lib/types';
import { CountUp } from './CountUp';
import { Icon } from './ui';

interface Props {
  date: string;
  subtitle?: React.ReactNode;
  status?: React.ReactNode;
  columns: Column[];
  totals: Values;
  kpis?: Kpi[];
  history?: HistoryDay[];
  onPickDay?: (day: string) => void;
  maxDay?: string;
  /** The tallies show one team: the day-before deltas and the trend stay those of the activity. */
  teamName?: string;
  /**
   * `strip` (dashboard views): the agents' indicators fill one even row and the outside KPIs sit
   * in a compact band under it. `grid` (default, public screen): every tile in one grid.
   */
  kpiLayout?: 'grid' | 'strip';
  /** Admins on the draft: a click on an outside KPI opens its editor (strip layout). */
  onEditKpi?: (kpi: Kpi) => void;
}

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));

function Delta({ column, today, before }: { column: Column; today: number | null; before: number | null }) {
  if (today === null || before === null) return <span>&nbsp;</span>;
  const diff = today - before;
  if (Math.abs(diff) < (column.format === 'percent' ? 0.0005 : 0.5)) return <span>Comme la veille</span>;
  const text = column.format === 'percent' ? `${(diff * 100).toFixed(column.decimals ?? 1).replace('.', ',')} pt` : formatValue(Math.abs(diff), column);
  return (
    <span>
      <b className={diff > 0 ? 'up' : 'down'}>
        {diff > 0 ? '+' : column.format === 'percent' ? '' : '−'}
        {text}
      </b>{' '}
      par rapport à la veille
    </span>
  );
}

// A percentage with the decimals the indicator declares (0 → "48 %", 1 → "25,0 %").
function formatKpi(kpi: Kpi) {
  if (kpi.value === null) return 'No data';
  const decimals = kpi.decimals ?? 0;
  return `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(kpi.value * 100)}\u202f%`;
}

// An indicator read from an outside source: it isn't an agents' total and has no trend to select.
// Its color is its verdict; without data it says so instead of looking like a bad 0 %.
// The caption names the source it comes from; an indicator without one shows no caption.
// A value typed by an admin says so (and by whom, except on the public page) instead of naming the source.
// With onEdit (admins on the draft), the chip opens the editor.
function KpiTally({ kpi, compact, onEdit }: { kpi: Kpi; compact?: boolean; onEdit?: (kpi: Kpi) => void }) {
  const caption = kpi.manual
    ? `Saisi${kpi.manual.by ? ` par ${kpi.manual.by}` : ' à la main'} ${ago(kpi.manual.at)}`
    : !kpi.source ? '\u00a0' : kpi.capturedAt ? `${kpi.source}, relevé ${ago(kpi.capturedAt)}` : `Pas de relevé ${kpi.source}`;
  if (compact) {
    const content = (
      <>
        <span className="kpi-chip-text">
          <strong>{kpi.label}{onEdit && <Icon name="edit" size={13} />}</strong>
          <small>{caption}</small>
        </span>
        <span className="kpi-chip-value">{formatKpi(kpi)}</span>
      </>
    );
    return onEdit ? (
      <button type="button" className="kpi-chip" data-level={kpi.level ?? 'none'} data-manual={Boolean(kpi.manual) || undefined} title={`Saisir ${kpi.label}`} onClick={() => onEdit(kpi)}>{content}</button>
    ) : (
      <div className="kpi-chip" data-level={kpi.level ?? 'none'} data-manual={Boolean(kpi.manual) || undefined} title={kpi.hint}>{content}</div>
    );
  }
  return (
    <div className="tally tally-kpi" data-level={kpi.level ?? 'none'} title={kpi.hint}>
      <span className="tally-label">
        <i aria-hidden />
        {kpi.label}
      </span>
      <div className="tally-value">{formatKpi(kpi)}</div>
      <div className="tally-delta">{caption}</div>
    </div>
  );
}

// The day's totals: one colored tally per indicator. Selecting a tally charts that indicator
// over the last days below; each day of the chart also opens that date.
export function Scoreboard({ date, subtitle, status, columns, totals, kpis = [], history, onPickDay, maxDay, teamName, kpiLayout = 'grid', onEditKpi }: Props) {
  const tallies = indicatorColumns(columns);
  // Many indicators always get even rows of cards with the outside KPIs in their own band.
  const strip = kpiLayout === 'strip' || tallies.length > MAX_ROW_INDICATORS;
  const perRow = tallies.length > MAX_ROW_INDICATORS ? Math.ceil(tallies.length / Math.ceil(tallies.length / MAX_ROW_INDICATORS)) : tallies.length;
  const [selected, setSelected] = useState(() => (tallies.find((c) => c.primary) ?? tallies[0])?.key);
  const metric = tallies.find((c) => c.key === selected) ?? tallies[0];

  const index = history?.findIndex((d) => d.date === date) ?? -1;
  // A day without any data (nothing extracted or published) is not a fair comparison.
  const before = index > 0 ? history![index - 1].totals : null;
  const previous = before && Object.values(before).some((v) => Number(v) > 0) ? before : null;
  const peak = Math.max(...(history ?? []).map((d) => num(d.totals?.[metric?.key ?? '']) ?? 0), metric?.format === 'percent' ? 0.01 : 1);

  return (
    <section className="board" aria-label={`Totaux du ${dayLong(date)}`}>
      <div className="board-top">
        <div className="board-date">
          <strong>{dayLong(date)}</strong>
          {teamName && <span>{teamName}</span>}
          {subtitle && <span>{subtitle}</span>}
        </div>
        {status && <div className="board-status">{status}</div>}
      </div>

      {/* --n: how many indicators share a row, so they divide it evenly whatever the activity.
          Up to MAX_ROW_INDICATORS they all share one row; beyond, they wrap into even rows (6 + 5 for 11). */}
      <div className="tallies" data-layout={strip ? 'strip' : kpiLayout} style={strip ? ({ '--n': perRow } as React.CSSProperties) : undefined}>
        {tallies.map((column, i) => (
          <button
            key={column.key}
            type="button"
            className="tally"
            data-row-start={strip && i > 0 && i % perRow === 0 ? '' : undefined}
            data-wrapped={strip && i >= perRow ? '' : undefined}
            data-tone={column.tone ?? 'slate'}
            data-value-level={columnLevel(totals[column.key], column) ?? undefined}
            aria-pressed={column.key === metric?.key}
            onClick={() => setSelected(column.key)}
            title={column.hint}
          >
            <span className="tally-label">
              <i aria-hidden />
              {column.label}
            </span>
            <div className="tally-value">
              <CountUp
                value={num(totals[column.key])}
                format={(n) => (column.format === 'int' && n !== null ? formatValue(Math.round(n), column) : formatValue(n, column))}
              />
            </div>
            <div className="tally-delta">
              <Delta column={column} today={num(totals[column.key])} before={previous && !teamName ? num(previous[column.key]) : null} />
            </div>
          </button>
        ))}
        {!strip && kpis.map((kpi) => <KpiTally key={kpi.key} kpi={kpi} />)}
      </div>

      {strip && kpis.length > 0 && (
        <div className="kpi-band" aria-label="Indicateurs des sources externes">
          {kpis.map((kpi) => <KpiTally key={kpi.key} kpi={kpi} compact onEdit={onEditKpi} />)}
        </div>
      )}

      {history && history.length > 0 && metric && (
        <div className="trend" data-tone={metric.tone ?? 'slate'}>
          <div className="trend-head">
            <span>
              <strong>{metric.label}</strong> sur les {history.length} derniers jours{teamName ? ', toute l’activité' : ''}
              {metric.hint ? ` · ${metric.hint}` : ''}
            </span>
            {onPickDay && (
              <label>
                <span className="sr-only">Choisir une autre date</span>
                <input type="date" value={date} max={maxDay} onChange={(e) => e.target.value && onPickDay(e.target.value)} />
              </label>
            )}
          </div>
          <div className="strip" role="group" aria-label={`${metric.label} par jour`}>
            {history.map((day) => {
              const value = num(day.totals?.[metric.key]);
              return (
                <button
                  key={day.date}
                  type="button"
                  className="strip-day"
                  data-value-level={columnLevel(value, metric) ?? undefined}
                  aria-pressed={day.date === date}
                  data-empty={!value}
                  onClick={() => onPickDay?.(day.date)}
                  disabled={!onPickDay}
                  title={`${dayLong(day.date)} : ${day.totals ? formatValue(value, metric) : 'non publié'}`}
                >
                  <span className="strip-val">{value ? formatValue(value, metric) : ''}</span>
                  {/* The bar's height is a measurement: the day's value against the period's peak. */}
                  <span className="strip-bar" style={{ height: `${Math.max(3, ((value ?? 0) / peak) * 72)}px` }} />
                  <span className="strip-num">{dayNumber(day.date)}</span>
                  <span className="strip-wd">{dayShort(day.date)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

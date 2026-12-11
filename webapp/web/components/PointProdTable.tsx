'use client';

import { useMemo, useState } from 'react';
import { EmptyState, Icon } from '@/components/ui';
import { columnLevel, dateTime, formatValue } from '@/lib/format';
import type { Column, Correction, Row, Values } from '@/lib/types';

interface Props {
  columns: Column[];
  rows: Row[];
  totals: Values;
  query: string;
  showTeam?: boolean;
  corrections?: Record<number, Correction>;
  /** Shows the "Corriger" action of each agent. */
  onCorrect?: (row: Row) => void;
  /** A team leader only corrects the agents of their teams. */
  correctable?: (row: Row) => boolean;
  /** Public page: names and teams only. */
  namesOnly?: boolean;
}

const TOP = 3;

export function PointProdTable({ columns, rows, totals, query, showTeam, corrections, onCorrect, correctable, namesOnly }: Props) {
  const primary = columns.find((c) => c.primary)?.key ?? columns[1]?.key;
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: primary ?? 'name', dir: -1 });

  // Ranks follow the primary column, whatever the current sort.
  const ranks = useMemo(() => {
    const ordered = [...rows].sort((a, b) => (Number(b[primary!]) || 0) - (Number(a[primary!]) || 0));
    return new Map(ordered.map((r, i) => [r.agentId, (Number(r[primary!]) || 0) > 0 ? i + 1 : null]));
  }, [rows, primary]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q ? rows.filter((r) => `${r.name} ${r.email ?? ''} ${r.matricule ?? ''}`.toLowerCase().includes(q)) : rows;
    return [...filtered].sort((a, b) => {
      const av = a[sort.key];
      const bv = b[sort.key];
      if (typeof av === 'string' || typeof bv === 'string') return String(av ?? '').localeCompare(String(bv ?? '')) * sort.dir;
      return ((Number(av) || 0) - (Number(bv) || 0)) * sort.dir || a.name.localeCompare(b.name);
    });
  }, [rows, query, sort]);

  // Bars are sized against the best value of each column.
  const maxima = useMemo(
    () => Object.fromEntries(columns.map((c) => [c.key, Math.max(0, ...rows.map((r) => Number(r[c.key]) || 0))])),
    [columns, rows],
  );

  const toggle = (key: string) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'name' ? 1 : -1 }));
  const numeric = columns.filter((c) => c.format !== 'text');

  return (
    <div className="table-wrap">
      <table className="pp-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                data-tone={c.format === 'text' ? undefined : c.tone ?? 'slate'}
                aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                title={c.hint}
              >
                <button type="button" onClick={() => toggle(c.key)}>
                  {c.label}
                  {sort.key === c.key && <span aria-hidden>{sort.dir === 1 ? '↑' : '↓'}</span>}
                </button>
              </th>
            ))}
            {onCorrect && <th><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody>
          {visible.map((row) => {
            const rank = ranks.get(row.agentId);
            const zero = numeric.every((c) => !Number(row[c.key]));
            const correction = corrections?.[row.agentId];
            return (
              <tr key={row.agentId} className={`${rank && rank <= TOP ? 'is-top' : ''} ${zero ? 'is-zero' : ''}`}>
                <td>
                  <div className="agent">
                    <span className="rank" aria-label={rank ? `Rang ${rank}` : 'Sans rang'}>{rank ?? '·'}</span>
                    <strong>
                      {row.name}
                      {correction && (
                        <span className="tag tag-warn" title={`Corrigé par ${correction.updatedBy} le ${dateTime(correction.updatedAt)}`}>
                          Corrigé
                        </span>
                      )}
                    </strong>
                    <small>
                      {[showTeam ? row.teamName : null, ...(namesOnly ? [] : [row.matricule ?? 'sans matricule', row.email ?? 'email Diabolocom inconnu'])].filter(Boolean).join(' · ')}
                    </small>
                  </div>
                </td>
                {numeric.map((c) => {
                  const value = Number(row[c.key]) || 0;
                  const scale = c.format === 'percent' ? 1 : maxima[c.key] || 1;
                  const corrected = correction && c.key in correction.values;
                  // Bars compare counts between agents; a rate or an extra source column reads better as a number.
                  const plain = c.tableOnly || c.format === 'percent';
                  return (
                    <td key={c.key} data-tone={c.tone ?? 'slate'} data-value-level={columnLevel(row[c.key], c) ?? undefined} className={c.key === primary ? 'cell-main' : undefined}>
                      <span className={`bar-cell${c.format === 'percent' ? ' tr-cell' : ''}${plain ? ' bar-cell-plain' : ''}`}>
                                                {!plain && (
                          <span className="bar" aria-hidden>
                            {/* The bar's width is a measurement: this value against the column's best. */}
                            <i style={{ width: `${Math.min(100, (value / scale) * 100)}%` }} />
                          </span>
                        )}
                        <b className={corrected ? 'is-corrected' : undefined} title={corrected ? `Valeur du robot : ${formatValue(correction.computed[c.key], c)}` : undefined}>
                          {formatValue(row[c.key], c)}
                        </b>
                      </span>
                    </td>
                  );
                })}
                {onCorrect && (
                  <td className="td-actions">
                    {(correctable?.(row) ?? true) && (
                      <button type="button" className="icon-btn" onClick={() => onCorrect(row)} aria-label={`Corriger ${row.name}`} title="Corriger">
                        <Icon name="edit" size={16} />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td>Total · {rows.length} agents</td>
            {numeric.map((c) => (
              <td key={c.key} data-tone={c.tone ?? 'slate'} data-value-level={columnLevel(totals[c.key], c) ?? undefined}>
                {formatValue(totals[c.key], c)}
              </td>
            ))}
            {onCorrect && <td />}
          </tr>
        </tfoot>
      </table>
      {visible.length === 0 && (
        <EmptyState compact icon="search" title={`Aucun agent ne correspond à « ${query} »`}>
          {namesOnly ? 'Cherchez par nom.' : 'Cherchez par nom, matricule ou email.'}
        </EmptyState>
      )}
    </div>
  );
}

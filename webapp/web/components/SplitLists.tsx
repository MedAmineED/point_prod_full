'use client';

import { useMemo, useState } from 'react';
import { columnLevel, formatValue, isWideActivity } from '@/lib/format';
import type { Column, PublicPointProd, TeamTotals, Values } from '@/lib/types';

type PublicRow = PublicPointProd['rows'][number];

interface Props {
  columns: Column[];
  rows: PublicRow[];
  totals: Values;
  teams: TeamTotals[];
  query: string;
}

const ALL = 'all';
const TEAM_TONES = ['teal', 'indigo', 'plum', 'gold', 'green', 'slate'] as const;
const TOP = 3;

// The full activity next to one list per team, however many teams there are: they share the
// screen on a line, scroll past the edge when they no longer fit, and become a choice on a phone.
// An activity with many columns keeps them on a line with compact tables; on narrower screens the
// full activity goes above the teams instead.
export function SplitLists({ columns, rows, totals, teams, query }: Props) {
  const [active, setActive] = useState(ALL);
  const toneOf = useMemo(() => new Map(teams.map((t, i) => [t.id, TEAM_TONES[i % TEAM_TONES.length]])), [teams]);
  const split = teams.length > 1;

  const lists = [
    { key: ALL, title: "Toute l'activité", rows, totals },
    ...(split ? teams.map((t) => ({ key: String(t.id), title: t.name, rows: rows.filter((r) => r.teamId === t.id), totals: t.totals, tone: toneOf.get(t.id) })) : []),
  ];
  const shown = lists.some((l) => l.key === active) ? active : ALL;
  const q = query.trim().toLowerCase();
  const primary = columns.find((c) => c.primary);
  const numeric = columns.filter((c) => c.format !== 'text');
  // Many columns: compact tables, whose rate cells drop the % sign their header already shows.
  const wide = isWideActivity(columns);
  const cell = (value: unknown, c: Column) => (wide && c.format === 'percent' ? formatValue(value, c).replace(/\u202f%$/, '') : formatValue(value, c));

  return (
    <>
      {split && (
        <div className="chips split-chips" role="group" aria-label="Liste à afficher">
          {lists.map((l) => (
            <button type="button" key={l.key} className="chip" aria-pressed={shown === l.key} onClick={() => setActive(l.key)}>
              {l.title}
            </button>
          ))}
        </div>
      )}

      <div className="split" data-single={!split} data-wide={wide}>
        {lists.map((list) => {
          // Ranks are those of this list, whatever the search hides.
          const ranked = list.rows.map((row, i) => ({ row, rank: primary && Number(row[primary.key]) > 0 ? i + 1 : null }));
          const visible = q ? ranked.filter(({ row }) => row.name.toLowerCase().includes(q)) : ranked;
          return (
            <section key={list.key} className="split-list panel" data-all={list.key === ALL} data-active={shown === list.key} aria-label={list.title}>
              <header className="split-head">
                <div>
                  <h2>
                    {'tone' in list && <i className="team-dot" data-tone={list.tone} aria-hidden />}
                    {list.title}
                  </h2>
                  <span>
                    {list.rows.length} agent{list.rows.length > 1 ? 's' : ''}
                  </span>
                </div>
                <dl className="split-stats" data-wide={wide}>
                  {numeric.filter(c => !c.tableOnly).map((c) => (
                    <div key={c.key} data-main={Boolean(c.primary)} data-tone={c.tone ?? 'slate'} data-value-level={columnLevel(list.totals[c.key], c) ?? undefined} title={c.hint}>
                      <dt>{c.shortLabel ?? c.label}</dt>
                      <dd>{formatValue(list.totals[c.key], c)}</dd>
                    </div>
                  ))}
                </dl>
              </header>
              <div className="split-scroll" tabIndex={0} aria-label={`Classement ${list.title}`}>
                <table className="split-table">
                  <thead>
                    <tr>
                      <th scope="col">Agent</th>
                      {numeric.map((c) => (
                        <th key={c.key} scope="col" title={c.hint} data-tone={c.tone ?? 'slate'} className={c.tableOnly ? 'split-column-wrap' : undefined}>
                          {c.shortLabel ?? c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map(({ row, rank }) => (
                      <tr key={row.agentId} className={rank === null ? 'is-zero' : undefined}>
                        <td>
                          <div className="split-agent">
                            <span className="split-rank" data-top={rank !== null && rank <= TOP} aria-label={rank ? `Rang ${rank}` : 'Sans rang'}>
                              {rank ?? '·'}
                            </span>
                            <span className="split-name" title={row.name}>{row.name}</span>
                            {list.key === ALL && split && (
                              <i className="team-dot" data-tone={toneOf.get(row.teamId)} title={row.teamName}>
                                <span className="sr-only">{row.teamName}</span>
                              </i>
                            )}
                          </div>
                        </td>
                        {numeric.map((c) => (
                          <td key={c.key} className={c.primary ? 'split-main' : undefined} data-tone={c.tone ?? 'slate'} data-value-level={columnLevel(row[c.key], c) ?? undefined}>
                            {cell(row[c.key], c)}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {visible.length === 0 && (
                      <tr>
                        <td colSpan={numeric.length + 1} className="split-none">
                          Aucun agent ne correspond à « {query} »
                        </td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      {numeric.map((c) => (
                        <td key={c.key} data-tone={c.tone ?? 'slate'} data-value-level={columnLevel(list.totals[c.key], c) ?? undefined}>
                          {cell(list.totals[c.key], c)}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}

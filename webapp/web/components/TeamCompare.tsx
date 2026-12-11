'use client';

import { columnLevel, formatValue } from '@/lib/format';
import type { Column, TeamTotals } from '@/lib/types';

interface Props {
  columns: Column[];
  teams: TeamTotals[];
  myTeamIds: number[];
  selected: number | null;
  onSelect: (teamId: number | null) => void;
}

// What each team did on the day; picking a team shows the point prod of that team alone.
export function TeamCompare({ columns, teams, myTeamIds, selected, onSelect }: Props) {
  const numeric = columns.filter((c) => c.format !== 'text' && !c.tableOnly);
  const ordered = [...teams].sort((a, b) => Number(myTeamIds.includes(b.id)) - Number(myTeamIds.includes(a.id)));
  return (
    <section className="panel" aria-label="Totaux par équipe">
      <div className="panel-head">
        <h2>Par équipe</h2>
        <div className="chips" role="group" aria-label="Point prod à afficher">
          <button type="button" className="chip" aria-pressed={selected === null} onClick={() => onSelect(null)}>
            Toute l&apos;activité
          </button>
          {ordered.map((t) => (
            <button type="button" key={t.id} className="chip" aria-pressed={selected === t.id} onClick={() => onSelect(t.id)}>
              {myTeamIds.includes(t.id) ? `Mon équipe · ${t.name}` : t.name}
            </button>
          ))}
        </div>
      </div>
      <div className="table-wrap">
        <table className="pp-table">
          <thead>
            <tr>
              <th>Équipe</th>
              <th>Agents</th>
              {numeric.map((c) => (
                <th key={c.key} data-tone={c.tone ?? 'slate'} title={c.hint}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ordered.map((t) => (
              <tr key={t.id} className={selected === t.id ? 'is-picked' : undefined}>
                <td>
                  <span className="cluster">
                    <strong>{t.name}</strong>
                    {myTeamIds.includes(t.id) && <span className="tag tag-info tag-plain">Mon équipe</span>}
                  </span>
                </td>
                <td>{t.agents}</td>
                {numeric.map((c) => (
                  <td key={c.key} data-tone={c.tone ?? 'slate'} data-value-level={columnLevel(t.totals[c.key], c) ?? undefined}>
                    {formatValue(t.totals[c.key], c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

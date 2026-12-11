'use client';

import { useState } from 'react';
import { Dialog, Icon, Loader } from '@/components/ui';
import { api } from '@/lib/api';
import { dateTime, dayLong, formatValue } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Column, Correction, PointProd, Row } from '@/lib/types';

interface Props {
  slug: string;
  date: string;
  row: Row;
  columns: Column[];
  correction?: Correction;
  onClose: () => void;
  onSaved: (next: PointProd) => void;
}

// One agent's editable figures for the day. A value equal to the robot's is not a correction.
export function CorrectionDialog({ slug, date, row, columns, correction, onClose, onSaved }: Props) {
  const { toast } = useSession();
  const editable = columns.filter((c) => c.editable);
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(editable.map((c) => [c.key, String(row[c.key] ?? 0)])));
  // Which request is running: the save or the return to the robot's values.
  const [pending, setPending] = useState<'save' | 'reset' | null>(null);
  const saving = pending !== null;

  // What the sources give for this column, whether or not it is corrected.
  const source = (key: string) => Number((correction ? correction.computed[key] : row[key]) ?? 0);

  async function send(values: Record<string, number | null>, kind: 'save' | 'reset' = 'save') {
    setPending(kind);
    try {
      onSaved(await api<PointProd>(`/activities/${slug}/point-prod/${date}/corrections/${row.agentId}`, { method: 'PUT', json: { values } }));
      toast(kind === 'reset' ? 'Valeurs du robot rétablies' : 'Correction enregistrée');
    } catch (e) {
      toast((e as Error).message, 'bad');
      setPending(null);
    }
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A value equal to the source is not a correction: the column keeps following the robot.
    send(Object.fromEntries(editable.map((c) => [c.key, Number(draft[c.key]) === source(c.key) ? null : Number(draft[c.key])])));
  }

  return (
    <Dialog
      title={`Corriger ${row.name}`}
      description={`${dayLong(date)}. Une valeur corrigée reste en place même si le robot repasse.`}
      onClose={onClose}
      onSubmit={save}
      locked={saving}
      actions={<>
        {correction && (
          <button type="button" className="btn btn-quiet" disabled={saving} aria-busy={pending === 'reset' || undefined} onClick={() => send(Object.fromEntries(editable.map((c) => [c.key, null])), 'reset')}>
            {pending === 'reset' ? <Loader size={16} /> : <Icon name="restore" size={16} />}
            Revenir aux valeurs du robot
          </button>
        )}
        <button type="button" className="btn" disabled={saving} onClick={onClose}>Annuler</button>
        <button type="submit" className="btn btn-primary" disabled={saving} aria-busy={pending === 'save' || undefined}>
          {pending === 'save' ? <Loader size={16} /> : <Icon name="check" size={16} />}
          {pending === 'save' ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </>}
    >
      <fieldset className="plain" disabled={saving}>
        {editable.map((c, index) => (
          <label key={c.key} className="field">
            <span>{c.label}</span>
            <input
              className="input"
              type="number"
              min={0}
              step={1}
              required
              autoFocus={index === 0}
              value={draft[c.key]}
              onChange={(e) => setDraft({ ...draft, [c.key]: e.target.value })}
            />
            <small>Valeur du robot : {formatValue(source(c.key), c)}</small>
          </label>
        ))}
      </fieldset>
      {correction && (
        <p className="note">Dernière correction par {correction.updatedBy} le {dateTime(correction.updatedAt)}.</p>
      )}
    </Dialog>
  );
}

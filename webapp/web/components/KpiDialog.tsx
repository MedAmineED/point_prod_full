'use client';

import { useState } from 'react';
import { Dialog, Icon, Loader } from '@/components/ui';
import { api } from '@/lib/api';
import { dateTime, dayLong } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Kpi, PointProd } from '@/lib/types';

interface Props {
  slug: string;
  date: string;
  kpi: Kpi;
  onClose: () => void;
  onSaved: (next: PointProd) => void;
}

const percent = (value: number, decimals: number) => (value * 100).toFixed(Math.max(decimals, 0)).replace('.', ',');

// An indicator typed by an admin for the day: it replaces the source's value until it is given back.
export function KpiDialog({ slug, date, kpi, onClose, onSaved }: Props) {
  const { toast } = useSession();
  const decimals = kpi.decimals ?? 0;
  const [draft, setDraft] = useState(kpi.value === null ? '' : percent(kpi.value, decimals));
  const [pending, setPending] = useState<'save' | 'reset' | null>(null);
  const url = `/activities/${slug}/point-prod/${date}/kpis/${encodeURIComponent(kpi.key)}`;

  async function send(kind: 'save' | 'reset') {
    const typed = draft.trim().replace(',', '.');
    const value = typed === '' ? null : Number(typed) / 100;
    if (kind === 'save' && value !== null && !(Number.isFinite(value) && value >= 0 && value <= 10)) {
      toast('Saisissez un pourcentage, par exemple 27,5', 'bad');
      return;
    }
    setPending(kind);
    try {
      onSaved(await api<PointProd>(url, kind === 'reset' ? { method: 'DELETE' } : { method: 'PUT', json: { value } }));
      toast(kind === 'reset' ? `${kpi.label} : valeur de ${kpi.source ?? 'la source'} rétablie` : `${kpi.label} enregistré`);
    } catch (e) {
      toast((e as Error).message, 'bad');
      setPending(null);
    }
  }

  return (
    <Dialog
      title={`Saisir ${kpi.label}`}
      description={`${dayLong(date)}. La valeur saisie remplace celle de ${kpi.source ?? 'la source'} jusqu’à ce que vous la rendiez ; tout est inscrit au journal.`}
      onClose={onClose}
      onSubmit={(event) => { event.preventDefault(); send('save'); }}
      locked={pending !== null}
      actions={<>
        {kpi.manual && (
          <button type="button" className="btn btn-quiet" disabled={pending !== null} aria-busy={pending === 'reset' || undefined} onClick={() => send('reset')}>
            {pending === 'reset' ? <Loader size={16} /> : <Icon name="restore" size={16} />}
            Revenir à {kpi.source ?? 'la source'}
          </button>
        )}
        <button type="button" className="btn" disabled={pending !== null} onClick={onClose}>Annuler</button>
        <button type="submit" className="btn btn-primary" disabled={pending !== null} aria-busy={pending === 'save' || undefined}>
          {pending === 'save' ? <Loader size={16} /> : <Icon name="check" size={16} />}
          {pending === 'save' ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </>}
    >
      <fieldset className="plain" disabled={pending !== null}>
        <label className="field">
          <span>{kpi.label} (%)</span>
          <input className="input" inputMode="decimal" autoFocus placeholder="Vide = No data" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <small>{kpi.manual ? `Saisi par ${kpi.manual.by ?? 'un admin'} le ${dateTime(kpi.manual.at)}` : kpi.value === null ? `Pas de valeur de ${kpi.source ?? 'la source'}` : `Valeur de ${kpi.source ?? 'la source'} : ${percent(kpi.value, decimals)} %`}</small>
        </label>
      </fieldset>
    </Dialog>
  );
}

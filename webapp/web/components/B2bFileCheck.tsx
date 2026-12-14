'use client';

// B2B only, inside the sales list: each sale checked against the agents' call log
// ("Historique Appels – Référence"). Found with "Transfert IN = Oui" → transfert, found otherwise → entrant,
// not found → non saisie (counted in TR global only).

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { dateTime, dayShort } from '@/lib/format';
import type { B2bChannel, B2bSale, B2bSalesPage } from '@/lib/types';
import styles from './B2bFileCheck.module.css';

export const B2B_CHANNEL: Record<B2bChannel, { label: string; tag: string }> = {
  unmatched: { label: 'Non saisie', tag: 'tag-bad' },
  transfer: { label: 'Transfert', tag: 'tag-info' },
  inbound: { label: 'Entrant', tag: 'tag-ok' },
};
const MATCHED_BY = { opportunity: 'opportunité', account: 'compte', phone: 'téléphone' } as const;

export type B2bFilter = 'all' | B2bChannel;

/** The day's classification, keyed by sale id; reloads with `revision` (after a sale is removed or restored). */
export function useB2bFileCheck(slug: string, date: string, enabled: boolean, revision: number) {
  const key = `${slug}/${date}/${revision}`;
  const [result, setResult] = useState<{ key: string; data?: B2bSalesPage; error?: string } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    api<B2bSalesPage>(`/activities/${encodeURIComponent(slug)}/b2b/sales?date=${encodeURIComponent(date)}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult({ key, data }); })
      .catch((e: Error) => { if (!controller.signal.aborted) setResult({ key, error: e.message }); });
    return () => controller.abort();
  }, [slug, date, enabled, key]);
  const current = result?.key === key ? result : null;
  const bySale = new Map((current?.data?.sales ?? []).map((sale) => [sale.id, sale]));
  return { data: current?.data, error: current?.error, bySale };
}

const percent = (value: number | null | undefined) => (value == null ? '—' : `${(value * 100).toFixed(2).replace('.', ',')} %`);

/** Four figures over the table; a click on one filters the list. */
export function B2bSummary({ data, error, filter, onFilter }: { data?: B2bSalesPage; error?: string; filter: B2bFilter; onFilter: (f: B2bFilter) => void }) {
  if (error) return <p className={`note-warn ${styles.error}`}>Contrôle avec le fichier des appels indisponible : {error}</p>;
  if (!data) return <div className={styles.summary} aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className={`panel ${styles.stat} ${styles.loading}`} />)}</div>;
  const count = (channel: B2bChannel) => data.sales.filter((s) => s.channel === channel).length;
  const card = (key: B2bFilter, label: string, value: number, hint: string, bad?: boolean) => (
    <button type="button" className={`panel ${styles.stat}`} aria-pressed={key !== 'all' && filter === key} onClick={() => onFilter(filter === key ? 'all' : key)}>
      <span className={styles.statLabel}>{label}</span>
      <strong className={bad && value ? styles.bad : undefined}>{value}</strong>
      <span className={styles.statHint}>{hint}</span>
    </button>
  );
  return (
    <>
      <div className={styles.summary} aria-label="Contrôle avec le fichier des appels">
        {card('unmatched', 'Ventes non saisies', count('unmatched'), 'Absentes du fichier des appels', true)}
        {card('transfer', 'Ventes transfert', count('transfer'), `TR transfert ${percent(data.totals.trTransfert)}`)}
        {card('inbound', 'Ventes entrantes', count('inbound'), `TR entrant ${percent(data.totals.trEntrant)}`)}
        {card('all', 'Clients', Number(data.totals.clientTotal ?? 0), `TR global ${percent(data.totals.trGlobal)} sur ${data.totals.leadTotal ?? 0} leads`)}
      </div>
      <p className={styles.source}>
        {data.callLog.available
          ? `Fichier « Historique Appels – Référence » lu ${dateTime(data.callLog.importedAt)} · ${data.callLog.rows} appels. Cliquez un chiffre pour filtrer la liste.`
          : 'Fichier des appels pas encore lu : il l’est à chaque extraction B2B. Jusque-là, toutes les ventes apparaissent comme non saisies.'}
      </p>
    </>
  );
}

/** The "Fichier" cell of a sale: its status and the call it was matched to. */
export function B2bStatusCell({ sale }: { sale?: B2bSale }) {
  if (!sale) return <td className={styles.cell}><span className="muted">—</span></td>;
  const channel = B2B_CHANNEL[sale.channel];
  return (
    <td className={styles.cell}>
      <span className={`tag ${channel.tag}`}>{channel.label}</span>
      {sale.call ? (
        <span className="cell-sub">
          {sale.call.sourceId}{sale.call.date ? ` · ${dayShort(sale.call.date)}` : ''} · {sale.call.expert ?? '—'} · par {sale.matchedBy ? MATCHED_BY[sale.matchedBy] : '—'}
        </span>
      ) : <span className="cell-sub">Introuvable dans le fichier</span>}
    </td>
  );
}

'use client';

import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ActivityViewNav } from '@/components/ActivityViewNav';
import { EmptyState, Icon, PageHeader, PanelLoader, SkeletonRows } from '@/components/ui';
import { useActivities } from '@/lib/activity-context';
import { api } from '@/lib/api';
import { dateTime, dayLong, dayShort, todayIso } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { B2bChannel, B2bSale, B2bSalesPage } from '@/lib/types';
import styles from '../sales/sales.module.css';
import own from './b2b.module.css';

const TITLE = 'Ventes vs fichier des appels';
const DESCRIPTION = 'Chaque vente Salesforce du jour est cherchée dans le fichier « Historique Appels – Référence » : par opportunité, puis par compte, puis par téléphone. « Transfert IN = Oui » en fait une vente transfert, sinon une vente entrante. Une vente introuvable n’a pas été saisie par l’agent : elle compte dans le TR global seulement.';

const CHANNEL: Record<B2bChannel, { label: string; tag: string }> = {
  unmatched: { label: 'Non saisie', tag: 'tag-bad' },
  transfer: { label: 'Transfert', tag: 'tag-info' },
  inbound: { label: 'Entrant', tag: 'tag-ok' },
};
const MATCHED_BY = { opportunity: 'opportunité', account: 'compte', phone: 'téléphone' } as const;
const FILTERS: { key: 'all' | B2bChannel; label: string }[] = [
  { key: 'all', label: 'Toutes' },
  { key: 'unmatched', label: 'Non saisies' },
  { key: 'transfer', label: 'Transfert' },
  { key: 'inbound', label: 'Entrant' },
];

const percent = (value: number | null | undefined) => (value == null ? '—' : `${(value * 100).toFixed(2).replace('.', ',')} %`);

function B2bSales() {
  const { slug } = useParams<{ slug: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { me } = useSession();
  const { current: overview } = useActivities();
  const date = search.get('date') || todayIso();
  const key = `${slug}/${date}`;
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState<'all' | B2bChannel>('all');
  const [result, setResult] = useState<{ key: string; data?: B2bSalesPage; error?: string } | null>(null);
  const canRead = Boolean(me?.canViewSales || me?.canManageSales);
  const data = result?.key === key ? result.data : undefined;
  const error = result?.key === key ? result.error : undefined;

  useEffect(() => {
    if (!canRead || me?.mustChangePassword) return;
    const controller = new AbortController();
    api<B2bSalesPage>(`/activities/${encodeURIComponent(slug)}/b2b/sales?date=${encodeURIComponent(date)}`, { signal: controller.signal })
      .then((value) => { if (!controller.signal.aborted) setResult({ key, data: value }); })
      .catch((e: Error) => { if (!controller.signal.aborted) setResult({ key, error: e.message }); });
    return () => controller.abort();
  }, [slug, date, key, revision, canRead, me?.mustChangePassword]);

  const activityName = data?.activity.name ?? (overview?.slug === slug ? overview.name : undefined);
  const navigate = (day: string) => router.push(`/activities/${encodeURIComponent(slug)}/b2b?date=${encodeURIComponent(day)}`);

  if (!me) {
    return <><PageHeader eyebrow={activityName} title={TITLE} description={DESCRIPTION} /><PanelLoader label="Chargement des ventes…" /></>;
  }
  if (!canRead) {
    return (
      <>
        <PageHeader eyebrow={activityName} title={TITLE} />
        <EmptyState framed icon="eyeOff" title="Accès réservé">Votre compte n’a pas accès à la liste des ventes.</EmptyState>
      </>
    );
  }

  const count = (channel: B2bChannel) => data?.sales.filter((s) => s.channel === channel).length ?? 0;
  const shown = data?.sales.filter((s) => filter === 'all' || s.channel === filter) ?? [];

  return (
    <>
      <PageHeader
        eyebrow={activityName}
        title={TITLE}
        description={DESCRIPTION}
        actions={<label className={styles.picker} htmlFor="b2b-date">
          <Icon name="calendar" size={16} />
          <span>Date des ventes</span>
          <input id="b2b-date" className="input" type="date" value={date} max={todayIso()} onChange={(event) => { if (event.target.value) navigate(event.target.value); }} />
        </label>}
      />

      <ActivityViewNav slug={slug} date={date} current="b2b" />

      {error ? (
        <EmptyState framed tone="error" icon="warning" title="Les ventes ne peuvent pas s’afficher" action={<button type="button" className="btn" onClick={() => setRevision((v) => v + 1)}>Réessayer</button>}>
          {error}
        </EmptyState>
      ) : !data ? (
        <section className="panel" aria-busy="true" aria-label="Ventes B2B">
          <div className={styles.head}><h2>Ventes <span>du {dayLong(date)}</span></h2></div>
          <SkeletonRows rows={8} columns={6} />
        </section>
      ) : (
        <>
          <section className={own.summary} aria-label="Résumé du jour">
            <Stat label="Ventes non saisies" value={count('unmatched')} tone={count('unmatched') ? 'bad' : undefined} hint="Absentes du fichier des appels" />
            <Stat label="Ventes transfert" value={count('transfer')} hint={`TR transfert ${percent(data.totals.trTransfert)}`} />
            <Stat label="Ventes entrantes" value={count('inbound')} hint={`TR entrant ${percent(data.totals.trEntrant)}`} />
            <Stat label="Clients" value={data.totals.clientTotal ?? 0} hint={`TR global ${percent(data.totals.trGlobal)} sur ${data.totals.leadTotal ?? 0} leads`} />
          </section>

          {!data.callLog.available && (
            <EmptyState framed compact tone="error" icon="warning" title="Fichier des appels pas encore lu">
              Il est lu à chaque extraction B2B. Jusque-là, toutes les ventes apparaissent comme non saisies.
            </EmptyState>
          )}

          <section className="panel" aria-label="Ventes B2B">
            <div className={styles.head}>
              <h2>{data.sales.length} vente{data.sales.length === 1 ? '' : 's'} <span>· {dayLong(data.date)}</span></h2>
              {data.callLog.importedAt && <span className={styles.range}>Fichier lu {dateTime(data.callLog.importedAt)} · {data.callLog.rows} appels</span>}
            </div>
            <div className={own.filters} role="group" aria-label="Filtrer les ventes">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" className={`btn btn-small ${filter === f.key ? 'btn-primary' : 'btn-quiet'}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                  {f.label}<b className={own.count}>{f.key === 'all' ? data.sales.length : count(f.key)}</b>
                </button>
              ))}
            </div>
            {shown.length ? (
              <div className="table-wrap" tabIndex={0} aria-label="Tableau des ventes B2B, défilement horizontal">
                <table className={`pp-table table-left ${styles.table}`}>
                  <thead><tr><th scope="col">Statut</th><th scope="col">Agent</th><th scope="col">Vente</th><th scope="col">Compte</th><th scope="col">Téléphone</th><th scope="col">Appel du fichier</th><th scope="col">Étape</th></tr></thead>
                  <tbody>{shown.map((sale) => <SaleRow key={sale.id} sale={sale} />)}</tbody>
                </table>
              </div>
            ) : (
              <EmptyState icon="sales" title={data.sales.length ? 'Aucune vente dans ce filtre' : 'Aucune vente pour ce jour'}>
                {data.sales.length ? 'Choisissez un autre filtre.' : 'Choisissez une autre date ou attendez la prochaine extraction.'}
              </EmptyState>
            )}
          </section>
        </>
      )}
    </>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: number; hint: string; tone?: 'bad' }) {
  return (
    <div className={`panel ${own.stat}`}>
      <span className={own.statLabel}>{label}</span>
      <strong className={tone === 'bad' ? own.bad : undefined}>{value}</strong>
      <span className={own.statHint}>{hint}</span>
    </div>
  );
}

function SaleRow({ sale }: { sale: B2bSale }) {
  const channel = CHANNEL[sale.channel];
  return (
    <tr className={sale.channel === 'unmatched' ? own.unmatched : undefined}>
      <td className={styles.nowrap}><span className={`tag ${channel.tag}`}>{channel.label}</span></td>
      <td className={own.person}>
        <span className="cell-title">{sale.agent?.fullName ?? sale.agentName}</span>
        <span className="cell-sub">{sale.agent?.matricule ?? 'Sans matricule'}</span>
      </td>
      <td className={own.sale}>
        <span className="cell-title">{sale.opportunityName}</span>
        <span className="cell-sub">{sale.externalId}</span>
      </td>
      <td className={`num ${styles.nowrap}`}>{sale.accountId || '—'}</td>
      <td className={`num ${styles.nowrap}`}>{sale.phone || '—'}</td>
      <td className={styles.nowrap}>
        {sale.call ? (
          <>
            <span className="cell-title">{sale.call.sourceId}{sale.call.date ? ` · ${dayShort(sale.call.date)}` : ''}</span>
            <span className="cell-sub">
              {sale.call.expert ?? '—'} · par {sale.matchedBy ? MATCHED_BY[sale.matchedBy] : '—'} · Transfert IN {sale.call.transferIn === true ? 'Oui' : sale.call.transferIn === false ? 'Non' : 'vide'}
            </span>
          </>
        ) : <span className="muted">Introuvable</span>}
      </td>
      <td><span className={styles.stage} title={sale.stage ?? undefined}>{sale.stage || '—'}</span></td>
    </tr>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<><PageHeader title={TITLE} description={DESCRIPTION} /><PanelLoader label="Chargement des ventes…" /></>}>
      <B2bSales />
    </Suspense>
  );
}

'use client';

import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ActivityViewNav } from '@/components/ActivityViewNav';
import { ReassignSaleDialog, RemoveSaleDialog, SaleCommentsDialog } from '@/components/SaleDialogs';
import { EmptyState, Icon, Loader, PageHeader, PanelLoader, SkeletonRows } from '@/components/ui';
import { useActivities } from '@/lib/activity-context';
import { api } from '@/lib/api';
import { dayLong, todayIso } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Sale, SalesPage } from '@/lib/types';
import styles from './sales.module.css';

const TITLE = 'Liste des ventes';
const DESCRIPTION = 'Les ventes reçues du robot pour cette activité, en lecture seule.';
const MANAGE_DESCRIPTION = 'Les ventes reçues du robot. Retirez une vente saisie par erreur, attribuez-la au bon agent ou commentez-la : tout est inscrit au journal.';

function Sales() {
  const { slug } = useParams<{ slug: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { me, toast } = useSession();
  const { current: overview } = useActivities();
  const date = search.get('date') || todayIso();
  const page = search.get('page') || '1';
  const key = `${slug}/${date}/${page}`;
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: SalesPage; error?: string } | null>(null);
  const [action, setAction] = useState<{ kind: 'remove' | 'reassign' | 'comments'; sale: Sale } | null>(null);
  const canRead = Boolean(me?.canViewSales || me?.canManageSales);
  const data = result?.key === key ? result.data : undefined;
  const error = result?.key === key ? result.error : undefined;
  // Moving between pages of the same day keeps the frame and shows a loader instead of a fresh skeleton.
  const changingPage = !data && !error && Boolean(result?.data && result.data.activity.slug === slug && result.data.date === date);

  useEffect(() => {
    if (!canRead || me?.mustChangePassword) return;
    const controller = new AbortController();
    api<SalesPage>(`/activities/${encodeURIComponent(slug)}/sales?date=${encodeURIComponent(date)}&page=${encodeURIComponent(page)}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult({ key, data }); })
      .catch((error: Error) => { if (!controller.signal.aborted) setResult({ key, error: error.message }); });
    return () => controller.abort();
  }, [slug, date, page, key, revision, canRead, me?.mustChangePassword]);

  const navigate = (day: string, nextPage = 1) => router.push(`/activities/${encodeURIComponent(slug)}/sales?date=${encodeURIComponent(day)}${nextPage > 1 ? `&page=${nextPage}` : ''}`);

  // The activity name is known from the context before the sales themselves arrive.
  const activityName = data?.activity.name ?? (overview?.slug === slug ? overview.name : undefined);

  if (!me) {
    return (
      <>
        <PageHeader eyebrow={activityName} title={TITLE} description={DESCRIPTION} />
        <PanelLoader label="Chargement des ventes…" />
      </>
    );
  }
  if (!canRead) {
    return (
      <>
        <PageHeader eyebrow={activityName} title={TITLE} />
        <EmptyState framed icon="eyeOff" title="Accès réservé">Votre compte n’a pas accès à la liste des ventes.</EmptyState>
      </>
    );
  }

  const manage = Boolean(data?.canManage);
  const description = me.canManageSales ? MANAGE_DESCRIPTION : DESCRIPTION;
  const done = () => { setAction(null); setRevision((value) => value + 1); };
  const restore = async (sale: Sale) => {
    try {
      await api(`/activities/${encodeURIComponent(slug)}/sales/${sale.id}/restore`, { method: 'POST' });
      toast('Vente remise dans les chiffres');
      setRevision((value) => value + 1);
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };
  const first = data ? (data.page - 1) * data.pageSize + 1 : 0;
  const last = data ? Math.min(data.page * data.pageSize, data.total) : 0;

  return (
    <>
      <PageHeader
        eyebrow={activityName}
        title={TITLE}
        description={description}
        actions={<label className={styles.picker} htmlFor="sales-date">
          <Icon name="calendar" size={16} />
          <span>Date des ventes</span>
          <input id="sales-date" className="input" type="date" value={date} max={todayIso()} onChange={(event) => { if (event.target.value) navigate(event.target.value); }} />
        </label>}
      />

      <ActivityViewNav slug={slug} date={date} current="sales" />

      {error ? (
        <EmptyState framed tone="error" icon="warning" title="Les ventes ne peuvent pas s’afficher" action={<button type="button" className="btn" onClick={() => setRevision((value) => value + 1)}>Réessayer</button>}>
          {error}
        </EmptyState>
      ) : !data ? (
        <section className="panel" aria-busy="true" aria-label="Liste des ventes">
          <div className={styles.head}><h2>Ventes <span>du {dayLong(date)}</span></h2></div>
          {changingPage ? <Loader page size={44} label={`Chargement de la page ${page}…`} /> : <SkeletonRows rows={8} columns={6} />}
        </section>
      ) : (
        <section className="panel" aria-label="Liste des ventes">
          <div className={styles.head}>
            <h2>{data.total} vente{data.total === 1 ? '' : 's'} <span>· {dayLong(data.date)}</span>{data.removed ? <span className={styles.removedCount}> · {data.removed} retirée{data.removed > 1 ? 's' : ''} des chiffres</span> : null}</h2>
            {data.total > 0 && data.sales.length > 0 && <span className={styles.range}>{first}–{last} sur {data.total}</span>}
          </div>
          {data.sales.length ? (
            <div className="table-wrap" tabIndex={0} aria-label="Tableau des ventes, défilement horizontal">
              <table className={`pp-table table-left ${styles.table}`}>
                <thead><tr><th scope="col">Agent</th><th scope="col">Vente</th><th scope="col">Téléphone</th><th scope="col">Offre</th><th scope="col">Fournisseur</th><th scope="col">Statut</th><th scope="col">Type</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {data.sales.map((sale) => (
                    <tr key={sale.id} className={sale.removedAt ? styles.removed : undefined}>
                      <td>
                        <span className="cell-title">{sale.agent?.fullName ?? sale.agentName}</span>
                        <span className="cell-sub">{sale.agentMatricule ?? 'Sans matricule'}{sale.reassignedAt ? ` · réattribuée (Salesforce : ${sale.agentName})` : sale.agent && sale.agent.fullName !== sale.agentName ? ` · Salesforce : ${sale.agentName}` : ''}</span>
                      </td>
                      <td>
                        <span className="cell-title">{sale.opportunityName}</span>
                        <span className="cell-sub">{sale.externalId}</span>
                        {sale.removedAt && <span className={styles.removedNote}>Retirée par {sale.removedBy ?? '—'} : {sale.removedReason}</span>}
                      </td>
                      <td className={`num ${styles.nowrap}`}>{sale.phone || '—'}</td>
                      <td className={styles.offer}>{sale.offer || '—'}</td>
                      <td className={styles.nowrap}>{sale.provider || '—'}</td>
                      <td><span className={styles.stage} title={sale.stage ?? undefined}>{sale.stage || '—'}</span></td>
                      <td className={styles.nowrap}><span className="tag tag-plain" title={sale.kind}>{shortKind(sale.kind)}</span></td>
                      <td className={styles.actions}>
                        <button type="button" className="btn btn-quiet btn-small" title="Commentaires" aria-label={`Commentaires (${sale.comments ?? 0})`} onClick={() => setAction({ kind: 'comments', sale })} disabled={!manage && !sale.comments}>
                          <Icon name="info" size={15} />{sale.comments ? <b>{sale.comments}</b> : null}
                        </button>
                        {manage && !sale.removedAt && (
                          <button type="button" className="btn btn-quiet btn-small" title="Changer l’agent" aria-label="Changer l’agent" onClick={() => setAction({ kind: 'reassign', sale })}>
                            <Icon name="users" size={15} />
                          </button>
                        )}
                        {manage && (sale.removedAt ? (
                          <button type="button" className="btn btn-quiet btn-small" title="Remettre dans les chiffres" onClick={() => restore(sale)}>
                            <Icon name="restore" size={15} />Rétablir
                          </button>
                        ) : (
                          <button type="button" className="btn btn-quiet btn-small btn-danger" title="Retirer des chiffres" aria-label="Retirer la vente" onClick={() => setAction({ kind: 'remove', sale })}>
                            <Icon name="trash" size={15} />
                          </button>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={data.total ? 'chevronLeft' : 'sales'}
              title={data.total ? 'Cette page ne contient aucune vente' : 'Aucune vente pour ce jour'}
              action={data.total > 0 && <button type="button" className="btn" onClick={() => navigate(date)}>Première page</button>}
            >
              {data.total ? 'Revenez à la première page pour consulter les ventes.' : 'Choisissez une autre date ou attendez la prochaine extraction.'}
            </EmptyState>
          )}
          {data.total > 0 && data.sales.length > 0 && (
            <div className={styles.foot}>
              <span className="muted">Page {data.page} sur {data.totalPages}</span>
              <div className={styles.pages}>
                <button type="button" className="btn btn-small" aria-label="Page précédente" disabled={data.page <= 1} onClick={() => navigate(date, data.page - 1)}>
                  <Icon name="chevronLeft" size={16} />
                  Précédente
                </button>
                <button type="button" className="btn btn-small" aria-label="Page suivante" disabled={data.page >= data.totalPages} onClick={() => navigate(date, data.page + 1)}>
                  Suivante
                  <Icon name="chevronRight" size={16} />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {action?.kind === 'remove' && <RemoveSaleDialog slug={slug} sale={action.sale} onClose={() => setAction(null)} onDone={done} />}
      {action?.kind === 'reassign' && data?.agents && <ReassignSaleDialog slug={slug} sale={action.sale} agents={data.agents} onClose={() => setAction(null)} onDone={done} />}
      {action?.kind === 'comments' && <SaleCommentsDialog slug={slug} sale={action.sale} canWrite={manage} onClose={() => setAction(null)} onDone={done} />}
    </>
  );
}

/** Salesforce record types read "France : Opportunité Box": the last word is the one that differs. */
const shortKind = (kind: string) => kind.replace(/^.*Opportunit[ée]\s+/i, '') || '—';

export default function Page() {
  return (
    <Suspense fallback={<><PageHeader title={TITLE} description={DESCRIPTION} /><PanelLoader label="Chargement des ventes…" /></>}>
      <Sales />
    </Suspense>
  );
}

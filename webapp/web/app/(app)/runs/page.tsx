'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { RunTag } from '@/components/StatusTag';
import { EmptyState, Icon, Loader, PageHeader, PanelLoader } from '@/components/ui';
import { useActivities } from '@/lib/activity-context';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Run } from '@/lib/types';
import styles from './runs.module.css';

const PAGE_SIZE = 30;
const STATUS_OPTIONS = [
  { value: 'RUNNING', label: 'En cours' }, { value: 'SUCCESS', label: 'Réussie' },
  { value: 'PARTIAL', label: 'Partielle' }, { value: 'FAILED', label: 'Échouée' },
];
const duration = (run: Run) => {
  if (!run.finishedAt) return null;
  const seconds = Math.max(0, Math.round((new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime()) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
};
interface RunResults { key: string; runs: Run[]; loading: boolean; hasMore: boolean; error: string | null }

export default function RunsPage() {
  const { me } = useSession();
  const { activities, error: activitiesError, reload: reloadActivities } = useActivities();
  const search = useSearchParams();
  const router = useRouter();
  const activity = search.get('activity') ?? '';
  const status = search.get('status') ?? '';
  const from = search.get('from') ?? '';
  const to = search.get('to') ?? '';
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries({ activity, status, from, to })) if (value) params.set(name, value);
  const filterKey = params.toString();
  const rangeError = Boolean(from && to && from > to);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<RunResults | null>(null);
  const controller = useRef<AbortController | null>(null);
  const view = result?.key === filterKey ? result : null;
  const runs = view?.runs ?? [];
  const selectedActivity = activities?.find((item) => item.slug === activity);

  useEffect(() => {
    if (!me?.canViewRuns || me.mustChangePassword) return;
    const request = new AbortController();
    controller.current = request;
    setResult({ key: filterKey, runs: [], loading: !rangeError, hasMore: false, error: rangeError ? 'La date de début doit précéder ou correspondre à la date de fin.' : null });
    if (!rangeError) api<Run[]>(`/runs?${filterKey}${filterKey ? '&' : ''}limit=${PAGE_SIZE}`, { signal: request.signal })
      .then((runs) => { if (!request.signal.aborted) setResult({ key: filterKey, runs, loading: false, hasMore: runs.length === PAGE_SIZE, error: null }); })
      .catch((error: Error) => { if (!request.signal.aborted) setResult({ key: filterKey, runs: [], loading: false, hasMore: false, error: error.message }); });
    return () => request.abort();
  }, [filterKey, revision, rangeError, me?.canViewRuns, me?.mustChangePassword]);

  function update(name: string, value: string) {
    const next = new URLSearchParams(search.toString());
    next.delete('after');
    if (value) next.set(name, value); else next.delete(name);
    router.push(`/runs${next.size ? `?${next}` : ''}`, { scroll: false });
  }

  async function loadMore() {
    const request = controller.current;
    if (!view || view.loading || !view.hasMore || !runs.length || !request || request.signal.aborted) return;
    const after = runs[runs.length - 1].id;
    setResult({ ...view, loading: true, error: null });
    try {
      const next = await api<Run[]>(`/runs?${filterKey}${filterKey ? '&' : ''}limit=${PAGE_SIZE}&after=${after}`, { signal: request.signal });
      if (request.signal.aborted) return;
      setResult((previous) => previous?.key === filterKey ? {
        ...previous, runs: [...previous.runs, ...next.filter((run) => !previous.runs.some((existing) => existing.id === run.id))],
        hasMore: next.length === PAGE_SIZE, loading: false, error: null,
      } : previous);
    } catch (error) {
      if (!request.signal.aborted) setResult((previous) => previous?.key === filterKey ? { ...previous, loading: false, error: (error as Error).message } : previous);
    }
  }

  if (!me) {
    return (
      <>
        <PageHeader title="Extractions" description="Les passages du robot, leurs résultats et les sources récupérées." />
        <PanelLoader label="Chargement des extractions…" />
      </>
    );
  }
  if (!me.canViewRuns) {
    return (
      <>
        <PageHeader title="Extractions" />
        <EmptyState framed icon="eyeOff" title="Accès réservé">Votre compte n’a pas accès à l’historique des extractions.</EmptyState>
      </>
    );
  }

  const loading = !view || (view.loading && runs.length === 0);
  const refreshing = Boolean(view?.loading && runs.length === 0);
  const loadingMore = Boolean(view?.loading && runs.length > 0);

  return (
    <>
      <PageHeader
        title={`Extractions${selectedActivity ? ` ${selectedActivity.name}` : ''}`}
        description="Les passages du robot, leurs résultats et les sources récupérées."
        actions={<button type="button" className="btn" onClick={() => setRevision((value) => value + 1)} disabled={view?.loading} aria-busy={refreshing || undefined}>
          {refreshing ? <Loader size={16} /> : <Icon name="runs" size={16} />}
          Actualiser
        </button>}
      />

      <section className={`panel ${styles.filters}`} aria-label="Filtres des extractions">
        <label className={`field ${styles.activity}`} htmlFor="runs-activity"><span>Activité</span><select id="runs-activity" className="select" value={activity} onChange={(event) => update('activity', event.target.value)}>
          <option value="">Toutes les activités</option>
          {activity && !selectedActivity && <option value={activity}>{activity}</option>}
          {activities?.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}
        </select></label>
        <label className={`field ${styles.status}`} htmlFor="runs-status"><span>Statut</span><select id="runs-status" className="select" value={status} onChange={(event) => update('status', event.target.value)}>
          <option value="">Tous les statuts</option>
          {status && !STATUS_OPTIONS.some((item) => item.value === status) && <option value={status}>{status}</option>}
          {STATUS_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select></label>
        <label className={`field ${styles.date}`} htmlFor="runs-from"><span>Du</span><input id="runs-from" className="input" type="date" value={from} max={to || undefined} aria-invalid={rangeError || undefined} onChange={(event) => update('from', event.target.value)} /></label>
        <label className={`field ${styles.date}`} htmlFor="runs-to"><span>Au</span><input id="runs-to" className="input" type="date" value={to} min={from || undefined} aria-invalid={rangeError || undefined} onChange={(event) => update('to', event.target.value)} /></label>
        {filterKey && <button type="button" className={`btn btn-quiet ${styles.clear}`} onClick={() => router.push('/runs', { scroll: false })}><Icon name="close" size={14} />Effacer</button>}
        <div className={styles.hint}>
          <span>Dates incluses, heure de Tunis.</span>
          {activitiesError && <span className="error-line">La liste des activités est indisponible. <button type="button" className="link-button" onClick={reloadActivities}>Réessayer</button></span>}
        </div>
      </section>

      <section className="panel run-results" aria-label="Historique des extractions" aria-busy={!view || view.loading} key={filterKey}>
        <div className="panel-head">
          <h2>{selectedActivity?.name ?? (activity || 'Toutes les activités')}</h2>
          <span className="muted small" role="status">{runs.length} extraction{runs.length === 1 ? '' : 's'} affichée{runs.length === 1 ? '' : 's'}</span>
        </div>
        {loading && !view?.error && <Loader page size={44} label="Chargement des extractions…" />}
        {view?.error && (
          <EmptyState
            compact
            tone="error"
            icon="warning"
            title="L’historique ne peut pas s’afficher"
            action={!rangeError && <button type="button" className="btn btn-small" onClick={() => runs.length ? loadMore() : setRevision((value) => value + 1)}>Réessayer</button>}
          >
            {view.error}
          </EmptyState>
        )}
        {view && !view.loading && !view.error && runs.length === 0 && (
          <EmptyState
            icon={filterKey ? 'filter' : 'runs'}
            title={filterKey ? 'Aucune extraction pour ces filtres' : 'Aucune extraction pour l’instant'}
            action={filterKey && <button type="button" className="btn btn-small" onClick={() => router.push('/runs', { scroll: false })}>Effacer les filtres</button>}
          >
            {filterKey ? 'Essayez une autre activité, un autre statut ou une période plus large.' : 'Le prochain passage du robot apparaîtra ici.'}
          </EmptyState>
        )}
        {runs.length > 0 && <ul className={styles.list}>
          {runs.map((run) => {
            const took = duration(run);
            return (
              <li key={run.id} className={styles.run}>
                <span className={styles.dot} data-status={run.status} />
                <div className={styles.text}>
                  <div className={styles.title}>
                    <strong>{run.activity.name}</strong>
                    <span className={styles.sep}>·</span>
                    <span>#{run.id}</span>
                    <RunTag status={run.status} />
                    <span className={styles.sep}>·</span>
                    <span>{dateTime(run.startedAt)}</span>
                    {took && <><span className={styles.sep}>·</span><span>{took}</span></>}
                    <span className={styles.sep}>·</span>
                    <span>{run.trigger === 'schedule' ? 'planifiée' : 'manuelle'}</span>
                    {run.host && <><span className={styles.sep}>·</span><span>{run.host}</span></>}
                  </div>
                  {run.message && <div className={styles.message}>{run.message}</div>}
                  {run.details?.sources && run.details.sources.length > 0 && (
                    <div className={styles.sources}>
                      {run.details.sources.map((source) => <span key={source.name} className={`tag ${source.status === 'success' ? 'tag-ok' : 'tag-bad'}`} title={source.error}>{source.name} {source.status === 'success' ? `· ${source.rows ?? 0} lignes` : '· échec'}</span>)}
                    </div>
                  )}
                </div>
                <div className={styles.figures}>
                  <strong>+{run.salesInserted}</strong>
                  <div>nouvelles ventes sur <b>{run.salesReceived}</b></div>
                  <div>{run.leadsReceived} lignes leads{run.agentsCreated ? ` · ${run.agentsCreated} agents créés` : ''}</div>
                </div>
              </li>
            );
          })}
        </ul>}
        {runs.length > 0 && (
          <div className={styles.foot}>
            <span className="muted">{view?.hasMore ? 'Les plus récentes d’abord' : 'Fin de l’historique pour ces filtres'}</span>
            {view?.hasMore && (
              <button type="button" className="btn btn-small" disabled={view.loading} aria-busy={loadingMore || undefined} onClick={loadMore}>
                {loadingMore ? <Loader size={14} /> : <Icon name="chevron" size={14} />}
                {loadingMore ? 'Chargement…' : 'Charger plus'}
              </button>
            )}
          </div>
        )}
      </section>
    </>
  );
}

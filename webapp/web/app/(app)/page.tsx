'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Scoreboard } from '@/components/Scoreboard';
import { PublicationTag, RunTag } from '@/components/StatusTag';
import { EmptyState, Icon, Loader, PageHeader, PanelLoader, SkeletonBoard } from '@/components/ui';
import { accentOf, monogram } from '@/lib/accent';
import { useActivities } from '@/lib/activity-context';
import { api } from '@/lib/api';
import { ago, columnLevel, dateTime, formatValue } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Run } from '@/lib/types';
import styles from './dashboard.module.css';

function RecentRuns({ slug, name }: { slug: string; name: string }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    api<Run[]>(`/runs?activity=${encodeURIComponent(slug)}&limit=5`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setRuns(data); })
      .catch((error: Error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [slug, revision]);

  return (
    <section className="panel" aria-label={`Extractions ${name}`} aria-busy={runs === null && !error}>
      <div className={styles.head}>
        <h2>Dernières extractions</h2>
        <Link className="btn btn-quiet btn-small" href={`/runs?activity=${encodeURIComponent(slug)}`}>
          Tout l&apos;historique
          <Icon name="arrowRight" size={16} />
        </Link>
      </div>

      <div className={styles.body}>
        {error ? (
          <EmptyState compact tone="error" icon="warning" title="Historique indisponible" action={<button type="button" className="btn btn-small" onClick={() => setRevision((value) => value + 1)}>Réessayer</button>}>
            {error}
          </EmptyState>
        ) : runs === null ? (
          <Loader page size={40} label="Chargement des extractions…" />
        ) : runs.length === 0 ? (
          <EmptyState compact icon="runs" title={`Aucune extraction pour ${name}`}>Le prochain passage du robot apparaîtra ici.</EmptyState>
        ) : (
          <ul className={styles.runs}>
            {runs.map((run) => (
              <li key={run.id} className={styles.run}>
                <span className="run-dot" data-status={run.status} />
                <div className={styles.runText}>
                  <div className={styles.runTitle}>Extraction #{run.id} <RunTag status={run.status} /></div>
                  <div className={styles.runMeta} title={run.message ?? undefined}>{dateTime(run.startedAt)} · {run.trigger === 'schedule' ? 'planifiée' : 'manuelle'}{run.message ? <> · <b>{run.message}</b></> : null}</div>
                </div>
                <div className={styles.runFigure}><strong>+{run.salesInserted}</strong>ventes</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default function Dashboard() {
  const { me } = useSession();
  const { activities, current: activity, error, select, reload } = useActivities();
  const router = useRouter();
  useEffect(() => { reload(); }, [reload]);
  const firstName = me?.name.split(' ')[0];
  const today = activity?.today;
  const primary = today?.columns.find((column) => column.primary);
  const others = today?.columns.filter((column) => column.format !== 'text' && !column.tableOnly && column.key !== primary?.key) ?? [];
  const ranked = today?.top.filter((row) => Number(row[primary?.key ?? '']) > 0) ?? [];
  const slugs = activities?.map((item) => item.slug) ?? [];
  const href = activity ? `/activities/${encodeURIComponent(activity.slug)}${me?.canViewDrafts ? '/published' : ''}` : '/';

  return (
    <>
      <PageHeader
        title={firstName ? `Bonjour ${firstName}` : 'Tableau de bord'}
        description={activity?.description ?? 'Le point prod et le suivi de vos activités.'}
        actions={activity && (
          <Link className="btn btn-primary" href={href}>
            Ouvrir le point prod
            <Icon name="arrowRight" size={16} />
          </Link>
        )}
      />

      {/* One switcher for the activity on screen; with a single activity there is nothing to choose. */}
      {activities && activities.length > 1 && (
        <nav className={styles.switcher} aria-label="Choisir une activité">
          {activities.map((item) => (
            <button key={item.slug} type="button" className={styles.switch} data-accent={accentOf(item.slug, slugs)} aria-pressed={activity?.slug === item.slug} aria-controls="activity-detail" onClick={() => select(item.slug)}>
              <span className={styles.tile} aria-hidden>{monogram(item.name)}</span>
              <span className={styles.switchText}>
                <strong>{item.name}{item.testMode && <span className="tag tag-warn">Test</span>}</strong>
                <small>{item.agents} agents actifs</small>
              </span>
            </button>
          ))}
        </nav>
      )}

      {error ? (
        <EmptyState framed tone="error" icon="warning" title="Les activités ne peuvent pas s’afficher" action={<button type="button" className="btn" onClick={reload}>Réessayer</button>}>
          {error}
        </EmptyState>
      ) : activities === null ? (
        <SkeletonBoard />
      ) : activities.length === 0 ? (
        <EmptyState framed icon="layers" title="Aucune activité pour l’instant">Demandez à votre superadmin de vous rattacher à une équipe.</EmptyState>
      ) : !activity || !today ? (
        <PanelLoader label="Chargement de l’activité…" />
      ) : (
        <section id="activity-detail" className="activity-focus" key={activity.slug} aria-label={activity.name}>
          <Scoreboard kpiLayout="strip" date={today.date} subtitle={activity.name}
            status={<><PublicationTag meta={today.meta} /><span>{today.meta.lastDataAt ? `Mis à jour ${ago(today.meta.lastDataAt)}` : 'Pas encore de données'}</span></>}
            columns={today.columns} totals={today.available ? today.totals : {}} kpis={today.kpis} history={activity.trend}
            onPickDay={(day) => router.push(`${href}?date=${encodeURIComponent(day)}`)} />
          <div className={styles.side}>
            <section className="panel" aria-label="Meilleurs agents du jour">
              <div className={styles.head}>
                <h2>Meilleur {primary?.label ?? 'score'} du jour</h2>
                {ranked.length > 0 && <small>{ranked.length} agent{ranked.length > 1 ? 's' : ''}</small>}
              </div>
              <div className={styles.body}>
                {today.available && ranked.length > 0 && primary ? (
                  <div>
                    {ranked.map((row, index) => (
                      <div key={row.agentId} className={styles.podium}>
                        <span className="rank">{index + 1}</span>
                        <div>
                          <strong>{row.name}</strong>
                          <div className="podium-facts">
                            {others.map((column) => <span key={column.key} data-tone={column.tone ?? 'slate'} data-value-level={columnLevel(row[column.key], column) ?? undefined}>{column.label} {formatValue(row[column.key], column)}</span>)}
                          </div>
                        </div>
                        <span className="podium-score" data-value-level={columnLevel(row[primary.key], primary) ?? undefined} title={primary.label}>{formatValue(row[primary.key], primary)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState compact icon={today.available ? 'sales' : 'published'} title={today.available ? 'Pas encore de vente aujourd’hui' : 'Pas encore publié'}>
                    {today.available ? 'Le classement apparaîtra après la prochaine extraction.' : 'Le classement apparaîtra après publication.'}
                  </EmptyState>
                )}
              </div>
            </section>
            {me?.canViewRuns && <RecentRuns key={activity.slug} slug={activity.slug} name={activity.name} />}
          </div>
        </section>
      )}
    </>
  );
}

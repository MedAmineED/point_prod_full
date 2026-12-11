'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { EmptyState, Icon, PageHeader, PanelLoader, SkeletonRows } from '@/components/ui';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { AuditEntry, AuditPage } from '@/lib/types';
import styles from './journal.module.css';

const TITLE = 'Journal des modifications';
const DESCRIPTION = 'Chaque modification faite dans Point Prod : qui, quand, sur quoi, avec les valeurs avant et après.';
const ROLES: Record<string, string> = { OWNER: 'Owner', SUPERADMIN: 'Superadmin', ADMIN: 'Admin', RESPONSABLE: 'Responsable', SYSTEM: 'Plateforme' };
const FAMILIES = [
  { value: 'sale.', label: 'Ventes' }, { value: 'kpi.', label: 'Indicateurs' }, { value: 'point-prod.', label: 'Point prod (corrections, publication)' },
  { value: 'agent.', label: 'Agents' }, { value: 'team.', label: 'Équipes' }, { value: 'user.', label: 'Utilisateurs' },
  { value: 'access.', label: 'Accès des responsables' }, { value: 'notification.', label: 'Notifications' }, { value: 'activity.', label: 'Activités' },
  { value: 'auth.', label: 'Connexion et mot de passe' },
];

// Details as label/value lines: before/after side by side, the rest as it is.
function Details({ entry }: { entry: AuditEntry }) {
  const { avant, après, ...rest } = (entry.details ?? {}) as Record<string, unknown>;
  const show = (value: unknown) => (value === null || value === undefined ? '—' : typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value));
  return (
    <div className={styles.details}>
      {(avant !== undefined || après !== undefined) && (
        <div className={styles.compare}>
          <div><span>Avant</span><pre>{show(avant)}</pre></div>
          <div><span>Après</span><pre>{show(après)}</pre></div>
        </div>
      )}
      {Object.entries(rest).map(([key, value]) => <div key={key} className={styles.extra}><span>{key}</span><pre>{show(value)}</pre></div>)}
      <div className={styles.request}>{entry.method} {entry.path} · réponse {entry.status}{entry.target ? ` · ${entry.target}` : ''}</div>
    </div>
  );
}

function Journal() {
  const { me } = useSession();
  const search = useSearchParams();
  const router = useRouter();
  const filters = { activity: search.get('activity') ?? '', user: search.get('user') ?? '', action: search.get('action') ?? '', from: search.get('from') ?? '', to: search.get('to') ?? '', page: search.get('page') ?? '' };
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const [result, setResult] = useState<{ query: string; data?: AuditPage; error?: string } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const data = result?.query === query ? result.data : undefined;
  const error = result?.query === query ? result.error : undefined;

  useEffect(() => {
    if (!me?.canViewJournal) return;
    const controller = new AbortController();
    api<AuditPage>(`/audit${query ? `?${query}` : ''}`, { signal: controller.signal })
      .then((d) => !controller.signal.aborted && setResult({ query, data: d }))
      .catch((e: Error) => !controller.signal.aborted && setResult({ query, error: e.message }));
    return () => controller.abort();
  }, [query, me?.canViewJournal]);

  const set = (name: keyof typeof filters, value: string) => {
    const next = new URLSearchParams(Object.entries({ ...filters, page: '', [name]: value }).filter(([, v]) => v));
    router.push(`/journal${next.size ? `?${next}` : ''}`, { scroll: false });
  };

  if (!me) return <><PageHeader title={TITLE} description={DESCRIPTION} /><PanelLoader label="Chargement du journal…" /></>;
  if (!me.canViewJournal) return <><PageHeader title={TITLE} /><EmptyState framed icon="eyeOff" title="Accès réservé">Votre compte n’a pas accès au journal.</EmptyState></>;

  const known = result?.data ?? data;
  return (
    <>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <section className={`panel ${styles.filters}`} aria-label="Filtres du journal">
        <label className="field"><span>Activité</span>
          <select className="select" value={filters.activity} onChange={(e) => set('activity', e.target.value)}>
            <option value="">Toutes</option>
            {known?.activities.map((a) => <option key={a.slug} value={a.slug}>{a.name}</option>)}
          </select>
        </label>
        <label className="field"><span>Personne</span>
          <select className="select" value={filters.user} onChange={(e) => set('user', e.target.value)}>
            <option value="">Tout le monde</option>
            {known?.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </label>
        <label className="field"><span>Type</span>
          <select className="select" value={filters.action} onChange={(e) => set('action', e.target.value)}>
            <option value="">Tout</option>
            {FAMILIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Du</span><input className="input" type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set('from', e.target.value)} /></label>
        <label className="field"><span>Au</span><input className="input" type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set('to', e.target.value)} /></label>
        {query && <button type="button" className="btn btn-quiet" onClick={() => router.push('/journal', { scroll: false })}><Icon name="close" size={15} />Effacer</button>}
      </section>

      <section className="panel" aria-label="Modifications" aria-busy={!data && !error}>
        {error ? (
          <EmptyState tone="error" icon="warning" title="Le journal ne peut pas s’afficher">{error}</EmptyState>
        ) : !data ? (
          <SkeletonRows rows={8} columns={4} />
        ) : data.entries.length === 0 ? (
          <EmptyState icon="search" title="Aucune modification">{query ? 'Aucune modification ne correspond à ces filtres.' : 'Les modifications apparaîtront ici dès la première.'}</EmptyState>
        ) : (
          <>
            <ul className={styles.list}>
              {data.entries.map((e) => (
                <li key={e.id} className={styles.entry} data-outcome={e.outcome}>
                  <button type="button" className={styles.row} aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
                    <span className={styles.when}>{dateTime(e.at)}</span>
                    <span className={styles.who}><strong>{e.user.name}</strong><small>{ROLES[e.user.role] ?? e.user.role}</small></span>
                    <span className={styles.what}>
                      {e.outcome === 'error' && <span className="tag tag-bad">Refusé</span>}
                      {e.summary}
                      <small>{[e.activity?.name, e.date ? `jour du ${e.date.split('-').reverse().join('/')}` : null].filter(Boolean).join(' · ')}</small>
                    </span>
                    <Icon name="chevron" size={16} className={styles.chevron} />
                  </button>
                  {open === e.id && <Details entry={e} />}
                </li>
              ))}
            </ul>
            <div className={styles.foot}>
              <span className="muted">{data.total} modification{data.total > 1 ? 's' : ''} · page {data.page} sur {data.totalPages}</span>
              <div className={styles.pages}>
                <button type="button" className="btn btn-small" disabled={data.page <= 1} onClick={() => set('page', String(data.page - 1))}><Icon name="chevronLeft" size={16} />Plus récentes</button>
                <button type="button" className="btn btn-small" disabled={data.page >= data.totalPages} onClick={() => set('page', String(data.page + 1))}>Plus anciennes<Icon name="chevronRight" size={16} /></button>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}

export default function Page() {
  return <Suspense fallback={<><PageHeader title={TITLE} description={DESCRIPTION} /><PanelLoader label="Chargement du journal…" /></>}><Journal /></Suspense>;
}

'use client';

import { isAdminRole } from '@/lib/roles';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { ActivityOverview, EloquantAgent, EloquantMappings } from '@/lib/types';
import { EmptyState, Icon, Loader, SearchField, SkeletonRows } from '../ui';
import styles from './manage.module.css';

/** The data source whose identifiers this tab maps. */
const FEATURE = 'debordement';
type ActivityChoice = Pick<ActivityOverview, 'slug' | 'name' | 'features'>;

function MappingRow({ slug, agent, onSaved }: { slug: string; agent: EloquantAgent; onSaved: (id: number, alias: string | null) => void }) {
  const { toast } = useSession();
  const [value, setValue] = useState(agent.agentEloquant ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = (value.trim().toLowerCase() || null) !== agent.agentEloquant;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !dirty) return;
    setBusy(true); setError(null);
    try {
      const result = await api<{ id: number; agentEloquant: string | null }>(`/activities/${encodeURIComponent(slug)}/debordement/agents/${agent.id}`, { method: 'PATCH', json: { agentEloquant: value.trim() || null } });
      setValue(result.agentEloquant ?? ''); onSaved(result.id, result.agentEloquant); toast('Identifiant Eloquant enregistré');
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <tr aria-busy={busy || undefined}>
      <td>
        <span className="cell-title">{agent.fullName}</span>
        <span className="cell-sub">{agent.matricule ?? 'Sans matricule'}{agent.deletedAt ? ' · Supprimé' : agent.status !== 'ACTIVE' ? ' · Masqué' : ''}</span>
      </td>
      <td className="muted">{agent.team.name}</td>
      <td>
        <form onSubmit={save} className={styles.mapping}>
          <input className="input" aria-label={`Identifiant Eloquant de ${agent.fullName}`} value={value} maxLength={191} list="eloquant-identifiers" disabled={busy} placeholder="Non associé" autoComplete="off" aria-invalid={error ? true : undefined} onChange={event => setValue(event.target.value)} />
          <button className="btn btn-small" disabled={busy || !dirty} aria-busy={busy || undefined}>
            {busy ? <Loader size={14} /> : <Icon name="check" size={14} />}
            {busy ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </form>
        {error && <span className={styles.mappingError} role="alert">{error}</span>}
      </td>
    </tr>
  );
}

export function EloquantTab({ activity, onActivity }: { activity: string | null; onActivity: (slug: string) => void }) {
  const { me } = useSession();
  const allowed = isAdminRole(me?.role) || me?.role === 'SUPERADMIN';
  const [activities, setActivities] = useState<ActivityChoice[] | null>(null);
  const [loaded, setLoaded] = useState<{ slug: string; data: EloquantMappings } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [revision, setRevision] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Only activities whose calculation reads the Débordement source have identifiers to map.
  const eligible = activities?.filter(item => item.features?.includes(FEATURE)) ?? [];
  const slug = eligible.find(item => item.slug === activity)?.slug ?? eligible[0]?.slug;
  const data = loaded && loaded.slug === slug ? loaded.data : null;

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    api<ActivityOverview[]>('/activities', { signal: controller.signal }).then(setActivities).catch(failure => !controller.signal.aborted && setError(failure.message));
    return () => controller.abort();
  }, [allowed]);

  useEffect(() => {
    if (!allowed || !slug) return;
    const controller = new AbortController();
    setError(null);
    api<EloquantMappings>(`/activities/${encodeURIComponent(slug)}/debordement/agents`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setLoaded({ slug, data: result }); })
      .catch(failure => !controller.signal.aborted && setError(failure.message))
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [allowed, slug, revision]);

  const refresh = () => { setRefreshing(true); setRevision(value => value + 1); };

  if (!allowed) {
    return (
      <EmptyState framed icon="users" title="Réservé aux administrateurs">
        La gestion des identifiants Eloquant est réservée aux administrateurs.
      </EmptyState>
    );
  }
  if (activities && eligible.length === 0) {
    return (
      <EmptyState framed icon="link" title="Aucune activité n’utilise la source Débordement">
        Les identifiants Eloquant ne concernent que les activités dont le calcul lit le Débordement. Créez-en une avec ce calcul pour associer ses agents.
      </EmptyState>
    );
  }
  const search = query.trim().toLowerCase();
  const agents = data?.agents.filter(agent => `${agent.fullName} ${agent.matricule ?? ''} ${agent.team.name} ${agent.agentEloquant ?? ''}`.toLowerCase().includes(search)) ?? [];
  const mapped = data?.agents.filter(agent => agent.agentEloquant).length ?? 0;
  return (
    <section className="panel" aria-labelledby="eloquant-title" aria-busy={refreshing || undefined}>
      <div className={styles.eloHead}>
        <h2 id="eloquant-title">Identifiants Eloquant</h2>
        {data && <span className="muted small">{mapped} / {data.agents.length} associé{mapped > 1 ? 's' : ''}</span>}
        <button type="button" className="icon-btn" title="Actualiser" aria-label="Actualiser les identifiants" onClick={refresh} disabled={!slug || refreshing} aria-busy={refreshing || undefined}>
          {refreshing ? <Loader size={16} /> : <Icon name="runs" size={17} />}
        </button>
      </div>
      <div className={styles.eloTools}>
        {eligible.length > 1 && (
          <select className="select" aria-label="Activité" value={slug ?? ''} disabled={!activities} onChange={event => onActivity(event.target.value)}>
            {eligible.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}
          </select>
        )}
        {eligible.length === 1 && <strong>{eligible[0].name}</strong>}
        <SearchField value={query} onChange={setQuery} placeholder="Nom, matricule, équipe ou identifiant" label="Rechercher un agent" />
      </div>
      <datalist id="eloquant-identifiers">{data?.sourceIdentifiers.map(alias => <option key={alias} value={alias} />)}</datalist>
      {error ? (
        <EmptyState compact tone="error" icon="warning" title="Les identifiants n’ont pas pu être chargés" action={<button type="button" className="btn" onClick={refresh}>Réessayer</button>}>
          {error}
        </EmptyState>
      ) : data ? (
        <div className="table-wrap">
          <table className={`pp-table table-left ${styles.eloTable}`}>
            <thead><tr><th>Agent</th><th>Équipe</th><th>Identifiant agent Eloquant</th></tr></thead>
            <tbody>{agents.map(agent => <MappingRow key={`${slug}-${agent.id}-${agent.agentEloquant ?? ''}`} slug={slug!} agent={agent} onSaved={(id, alias) => setLoaded(previous => previous?.slug === slug ? { slug: previous.slug, data: { ...previous.data, agents: previous.data.agents.map(item => item.id === id ? { ...item, agentEloquant: alias } : item) } } : previous)} />)}</tbody>
          </table>
          {agents.length === 0 && (
            <EmptyState compact icon="search" title="Aucun agent trouvé" action={search ? <button type="button" className="btn btn-quiet" onClick={() => setQuery('')}>Effacer la recherche</button> : undefined}>
              {search ? 'Aucun agent ne correspond à cette recherche.' : 'Cette activité n’a pas encore d’agent.'}
            </EmptyState>
          )}
        </div>
      ) : (
        <SkeletonRows rows={5} columns={3} />
      )}
      <p className="panel-note">Associez chaque agent à son identifiant Débordement ; un identifiant n&apos;appartient qu&apos;à un seul agent. Choisissez une suggestion ou saisissez l&apos;identifiant exact, videz le champ pour retirer l&apos;association. Les données source restent conservées.</p>
    </section>
  );
}

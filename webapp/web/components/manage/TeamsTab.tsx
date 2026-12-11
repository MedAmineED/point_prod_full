'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { ActivityOverview, TeamWithAgents } from '@/lib/types';
import { Dialog, EmptyState, Icon, Loader, PanelLoader, SearchField } from '../ui';
import styles from './manage.module.css';
import { useConfirm } from './useConfirm';

interface Candidate {
  matricule: string;
  name: string;
  jobTitle: string | null;
  current?: { teamId: number; teamName: string; activityName: string; sameActivity: boolean; removed: boolean };
}

const OUTCOME: Record<string, string> = { added: 'ajouté à', moved: 'transféré vers', restored: 'réintégré dans' };

function AddMemberDialog({ slug, team, onClose, onAdded }: { slug: string; team: TeamWithAgents; onClose: () => void; onAdded: () => void }) {
  const { toast } = useSession();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Candidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }
    // Only the latest search counts, whatever order the answers come back in.
    let current = true;
    setSearching(true);
    const timer = setTimeout(() => {
      api<Candidate[]>(`/activities/${slug}/teams/candidates?q=${encodeURIComponent(q)}`)
        .then((found) => current && setResults(found))
        .catch((e) => current && toast((e as Error).message, 'bad'))
        .finally(() => current && setSearching(false));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, slug, toast]);

  async function add(person: Candidate) {
    setBusy(person.matricule);
    try {
      const { outcome } = await api<{ outcome: string }>(`/activities/${slug}/teams/${team.id}/members`, { method: 'POST', json: { matricule: person.matricule } });
      toast(`${person.name} ${OUTCOME[outcome]} ${team.name}`);
      setAdded((list) => [...list, person.matricule]);
      onAdded();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(null);
    }
  }

  // What adding this person will do, and whether it is possible at all.
  function situation(person: Candidate): { text: string; action: string | null } {
    const { current } = person;
    if (added.includes(person.matricule)) return { text: `Dans ${team.name}`, action: null };
    if (!current) return { text: person.jobTitle ?? 'Poste non renseigné', action: 'Ajouter' };
    if (!current.sameActivity) return { text: `Déjà dans l'activité ${current.activityName}`, action: null };
    if (current.removed) return { text: 'Retiré du point prod', action: 'Réintégrer' };
    if (current.teamId === team.id) return { text: `Déjà dans ${team.name}`, action: null };
    return { text: `Actuellement dans ${current.teamName}`, action: 'Transférer' };
  }

  return (
    <Dialog
      title={`Ajouter un membre à ${team.name}`}
      description="Cherchez la personne dans l’annuaire, puis ajoutez-la ou transférez-la."
      onClose={onClose}
      locked={busy !== null}
      actions={
        <button type="button" className="btn btn-primary" onClick={onClose} disabled={busy !== null}>
          Terminé
        </button>
      }
    >
      <label className="field">
        <span>Nom ou matricule dans l&apos;annuaire</span>
        <input className="input" autoFocus placeholder="Nom ou EMP-10000" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {searching && !results && <Loader size={20} label="Recherche dans l’annuaire…" />}
      {results?.length === 0 && !searching && <p className="note">Personne ne correspond dans l&apos;annuaire.</p>}
      {results && results.length > 0 && (
        <div className="member-results" aria-busy={searching || undefined}>
          {results.map((person) => {
            const { text, action } = situation(person);
            const running = busy === person.matricule;
            return (
              <div key={person.matricule} className="member-result">
                <div className="grow">
                  <strong>{person.name}</strong>
                  <small>
                    {person.matricule}, {text}
                  </small>
                </div>
                {action ? (
                  <button type="button" className="btn btn-small" disabled={busy !== null} aria-busy={running || undefined} onClick={() => add(person)}>
                    {running && <Loader size={14} />}
                    {action}
                  </button>
                ) : (
                  added.includes(person.matricule) && <Icon name="check" size={16} className="muted" />
                )}
              </div>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}

interface Props {
  activity: string | null;
  onActivity: (slug: string) => void;
  /** Absent for those who cannot give rights. */
  onOpenAccess?: (slug: string) => void;
}

type Pending = { kind: 'create' } | { kind: 'rename'; id: number } | { kind: 'remove'; id: number } | { kind: 'move'; teamId: number } | { kind: 'removeAgents' } | null;

// The activity's teams side by side: add and remove members, tick agents and pick a team, or drag them across.
export function TeamsTab({ activity, onActivity, onOpenAccess }: Props) {
  const { me, toast } = useSession();
  const { confirm, dialog } = useConfirm();
  const [activities, setActivities] = useState<Pick<ActivityOverview, 'slug' | 'name'>[] | null>(null);
  const [teams, setTeams] = useState<TeamWithAgents[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const [addingTo, setAddingTo] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const dragged = useRef<number[]>([]);

  useEffect(() => {
    if (!me) return;
    api<ActivityOverview[]>('/activities')
      .then((all) => setActivities(all.filter((a) => me.permissions[a.slug]?.canManageTeams)))
      .catch((e) => setError(e.message));
  }, [me]);

  const slug = activities?.find((a) => a.slug === activity)?.slug ?? activities?.[0]?.slug ?? null;

  const load = useCallback(() => {
    if (slug) api<TeamWithAgents[]>(`/activities/${slug}/teams`).then(setTeams).catch((e) => setError(e.message));
  }, [slug]);
  useEffect(() => {
    setSelected([]);
    setRenaming(null);
    setTeams(null);
    load();
  }, [load]);

  async function act(promise: Promise<unknown>, message: string, busy: Pending = null) {
    setPending(busy);
    try {
      await promise;
      toast(message);
      load();
      return true;
    } catch (e) {
      toast((e as Error).message, 'bad');
      return false;
    } finally {
      setPending(null);
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (await act(api(`/activities/${slug}/teams`, { method: 'POST', json: { name } }), 'Équipe créée', { kind: 'create' })) setName('');
  }

  async function rename(event: React.FormEvent) {
    event.preventDefault();
    if (renaming && (await act(api(`/activities/${slug}/teams/${renaming.id}`, { method: 'PATCH', json: { name: renaming.name } }), 'Équipe renommée', { kind: 'rename', id: renaming.id }))) setRenaming(null);
  }

  async function remove(team: TeamWithAgents) {
    const ok = await confirm({ title: `Supprimer ${team.name} ?`, body: 'Cette équipe est vide. Ses anciens agents supprimés rejoignent la première équipe avec leur historique.', action: 'Supprimer', danger: true });
    if (ok) act(api(`/activities/${slug}/teams/${team.id}`, { method: 'DELETE' }), 'Équipe supprimée', { kind: 'remove', id: team.id });
  }

  async function move(agentIds: number[], team: TeamWithAgents) {
    const moved = await act(
      api(`/activities/${slug}/teams/move-agents`, { method: 'POST', json: { agentIds, teamId: team.id } }),
      `${agentIds.length > 1 ? `${agentIds.length} agents transférés` : 'Agent transféré'} vers ${team.name}`,
      { kind: 'move', teamId: team.id },
    );
    if (moved) setSelected((s) => s.filter((id) => !agentIds.includes(id)));
  }

  async function removeAgents(agentIds: number[], label: string) {
    const ok = await confirm({
      title: `Retirer ${label} ?`,
      body: 'Absent des prochains points prod, y compris si le robot reçoit encore ses chiffres. L’historique est conservé et « Ajouter un membre » permet de le réintégrer. Pour changer seulement d’équipe, utilisez le transfert.',
      action: 'Retirer',
      danger: true,
    });
    if (!ok) return;
    const removed = await act(api(`/activities/${slug}/teams/remove-agents`, { method: 'POST', json: { agentIds } }), agentIds.length > 1 ? `${agentIds.length} agents retirés` : 'Agent retiré', { kind: 'removeAgents' });
    if (removed) setSelected((s) => s.filter((id) => !agentIds.includes(id)));
  }

  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const matches = (team: TeamWithAgents) => team.agents.filter((a) => `${a.fullName} ${a.matricule ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  const toggleAll = (ids: number[]) => setSelected((s) => (ids.every((id) => s.includes(id)) ? s.filter((id) => !ids.includes(id)) : [...new Set([...s, ...ids])]));
  const busy = pending !== null;

  if (activities?.length === 0) {
    return (
      <EmptyState framed icon="users" title="Aucune activité à gérer">
        Créez d&apos;abord une activité, ou demandez le droit de gérer les équipes d&apos;une activité existante.
      </EmptyState>
    );
  }

  return (
    <>
      <div className={styles.toolbar}>
        {activities && activities.length > 1 ? (
          <div className="chips" role="group" aria-label="Activité">
            {activities.map((a) => (
              <button type="button" key={a.slug} className="chip" aria-pressed={a.slug === slug} onClick={() => onActivity(a.slug)}>
                {a.name}
              </button>
            ))}
          </div>
        ) : (
          <span className={styles.toolbarName}>{activities?.[0]?.name ?? ' '}</span>
        )}
        <SearchField value={query} onChange={setQuery} placeholder="Rechercher un agent" />
        <form className={styles.newTeam} onSubmit={create}>
          <input className="input" aria-label="Nom de la nouvelle équipe" required minLength={2} maxLength={80} placeholder="Nouvelle équipe" value={name} onChange={(e) => setName(e.target.value)} disabled={!slug || pending?.kind === 'create'} />
          <button className="btn" disabled={!slug || busy} aria-busy={pending?.kind === 'create' || undefined}>
            {pending?.kind === 'create' ? <Loader size={16} /> : <Icon name="plus" size={16} />}
            Créer l&apos;équipe
          </button>
        </form>
      </div>

      {error && (
        <EmptyState framed tone="error" icon="warning" title="Les équipes n’ont pas pu être chargées" action={<button type="button" className="btn" onClick={load}>Réessayer</button>}>
          {error}
        </EmptyState>
      )}
      {!teams && !error && <PanelLoader label="Chargement des équipes…" />}

      {teams?.length === 1 && (
        <p className={styles.hint}>Cette activité n&apos;a qu&apos;une équipe. Créez-en une deuxième pour découper l&apos;activité, puis faites-y glisser les agents.</p>
      )}

      {teams && (
        <div className={styles.board}>
          {teams.map((team) => {
            const shown = matches(team);
            const allPicked = shown.length > 0 && shown.every((a) => selected.includes(a.id));
            const removing = pending?.kind === 'remove' && pending.id === team.id;
            const renamingBusy = pending?.kind === 'rename' && pending.id === team.id;
            return (
              <section
                key={team.id}
                className={styles.column}
                data-target={dropTarget === team.id}
                aria-label={team.name}
                aria-busy={removing || renamingBusy || (pending?.kind === 'move' && pending.teamId === team.id) || undefined}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTarget(team.id);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropTarget(null);
                  const ids = dragged.current.filter((id) => !team.agents.some((a) => a.id === id));
                  if (ids.length) move(ids, team);
                }}
              >
                <header className={styles.columnHead}>
                  {renaming?.id === team.id ? (
                    <form className={styles.rename} onSubmit={rename}>
                      <input className="input" aria-label="Nom de l'équipe" required minLength={2} maxLength={80} autoFocus value={renaming.name} disabled={renamingBusy} onChange={(e) => setRenaming({ id: team.id, name: e.target.value })} />
                      <button className="btn btn-primary btn-small" disabled={busy} aria-busy={renamingBusy || undefined}>
                        {renamingBusy ? <Loader size={14} /> : <Icon name="check" size={14} />}
                        Renommer
                      </button>
                      <button type="button" className="icon-btn" aria-label="Annuler le renommage" disabled={renamingBusy} onClick={() => setRenaming(null)}>
                        <Icon name="close" size={16} />
                      </button>
                    </form>
                  ) : (
                    <div className={styles.title}>
                      <h2>{team.name}</h2>
                      <span className={styles.count} aria-label={`${team.agents.length} agent${team.agents.length > 1 ? 's' : ''}`}>{team.agents.length}</span>
                      <div className={styles.tools}>
                        <button type="button" className="icon-btn" title="Ajouter un membre" aria-label={`Ajouter un membre à ${team.name}`} disabled={busy} onClick={() => setAddingTo(team.id)}>
                          <Icon name="plus" size={17} />
                        </button>
                        <button type="button" className="icon-btn" title="Renommer" aria-label={`Renommer ${team.name}`} disabled={busy} onClick={() => setRenaming({ id: team.id, name: team.name })}>
                          <Icon name="edit" size={16} />
                        </button>
                        {shown.length > 1 && (
                          <button type="button" className="icon-btn" title={allPicked ? 'Tout désélectionner' : 'Tout sélectionner'} aria-label={`${allPicked ? 'Tout désélectionner' : 'Tout sélectionner'} dans ${team.name}`} aria-pressed={allPicked} disabled={busy} onClick={() => toggleAll(shown.map((a) => a.id))}>
                            <Icon name="check" size={16} />
                          </button>
                        )}
                        {!team.isDefault && team.agents.length === 0 && (
                          <button type="button" className="icon-btn" title="Supprimer l’équipe" aria-label={`Supprimer ${team.name}`} disabled={busy} aria-busy={removing || undefined} onClick={() => remove(team)}>
                            {removing ? <Loader size={16} /> : <Icon name="trash" size={16} />}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  <div className={styles.leaders}>
                    {team.leaders.length > 0 ? <span title={team.leaders.map((l) => l.name).join(', ')}>Team leader : {team.leaders.map((l) => l.name).join(', ')}</span> : <span className="faint">Pas de team leader</span>}
                    {onOpenAccess && slug && (
                      <button type="button" className="link-button" onClick={() => onOpenAccess(slug)}>
                        {team.leaders.length ? 'Changer' : 'Nommer'}
                      </button>
                    )}
                  </div>
                </header>
                <div className={styles.agents}>
                  {shown.map((agent) => (
                    <div
                      key={agent.id}
                      className={styles.agent}
                      draggable
                      onDragStart={(e) => {
                        dragged.current = selected.includes(agent.id) ? selected : [agent.id];
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', agent.fullName);
                      }}
                      onDragEnd={() => setDropTarget(null)}
                    >
                      <label>
                        <input type="checkbox" checked={selected.includes(agent.id)} onChange={() => toggle(agent.id)} />
                        <span>{agent.fullName}</span>
                      </label>
                      {agent.status !== 'ACTIVE' && <span className="tag tag-plain">Masqué</span>}
                      <button type="button" className={styles.agentRemove} aria-label={`Retirer ${agent.fullName}`} title="Retirer du point prod" disabled={busy} onClick={() => removeAgents([agent.id], agent.fullName)}>
                        <Icon name="close" size={12} />
                      </button>
                    </div>
                  ))}
                  {shown.length === 0 && <p className={styles.teamEmpty}>{query ? 'Aucun agent trouvé.' : 'Ajoutez un membre ou déposez des agents ici.'}</p>}
                </div>
                {team.isDefault && <p className={styles.teamFoot}>Les nouveaux agents du robot arrivent ici.</p>}
              </section>
            );
          })}
        </div>
      )}

      {selected.length > 0 && teams && (
        <div className={styles.moveBar} role="region" aria-label="Agents sélectionnés">
          <strong>{selected.length > 1 ? `${selected.length} agents sélectionnés` : '1 agent sélectionné'}</strong>
          <span>Transférer vers</span>
          <div className="chips">
            {teams.map((team) => {
              const moving = pending?.kind === 'move' && pending.teamId === team.id;
              return (
                <button
                  type="button"
                  key={team.id}
                  className="chip"
                  disabled={busy || selected.every((id) => team.agents.some((a) => a.id === id))}
                  aria-busy={moving || undefined}
                  onClick={() => move(selected.filter((id) => !team.agents.some((a) => a.id === id)), team)}
                >
                  {moving ? <Loader size={13} /> : null}
                  {team.name}
                </button>
              );
            })}
          </div>
          <button type="button" className="btn btn-small btn-danger" disabled={busy} aria-busy={pending?.kind === 'removeAgents' || undefined} onClick={() => removeAgents(selected, selected.length > 1 ? `${selected.length} agents` : '1 agent')}>
            {pending?.kind === 'removeAgents' ? <Loader size={14} /> : <Icon name="close" size={14} />}
            Retirer
          </button>
          <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setSelected([])}>
            Tout désélectionner
          </button>
        </div>
      )}
      {addingTo !== null && slug && teams?.some((t) => t.id === addingTo) && (
        <AddMemberDialog slug={slug} team={teams.find((t) => t.id === addingTo)!} onClose={() => setAddingTo(null)} onAdded={load} />
      )}
      {dialog}
    </>
  );
}

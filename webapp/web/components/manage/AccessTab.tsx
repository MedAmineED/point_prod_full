'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { AccessOverview, Employee, Rights } from '@/lib/types';
import { Dialog, EmptyState, Icon, Loader, PanelLoader, SearchField } from '../ui';
import styles from './manage.module.css';
import { useConfirm } from './useConfirm';

type Responsable = AccessOverview['users'][number];
type Activity = AccessOverview['activities'][number];
type Grant = Responsable['activities'][number];
interface Draft {
  activities: Grant[];
  teamIds: number[];
  /** Activities switched to "team leader" before a team is picked. */
  leading: number[];
}

const RIGHTS: { key: keyof Rights; label: string; hint: (scope: string) => string }[] = [
  { key: 'canEditAgents', label: 'Gérer les agents', hint: (scope) => `Ajouter, modifier, masquer et supprimer les agents de ${scope}.` },
  { key: 'canCorrect', label: 'Corriger les chiffres', hint: (scope) => `Corriger les leads, ventes et clients de ${scope}, avec les données en direct.` },
  { key: 'canPublish', label: 'Publier le point prod', hint: () => 'Publier le point prod de toute l’activité, avec les données en direct.' },
  { key: 'canManageTeams', label: 'Gérer les équipes', hint: () => 'Créer, renommer et supprimer les équipes de l’activité et y déplacer les agents.' },
  { key: 'canViewSales', label: 'Voir la liste des ventes', hint: (scope) => `Consulter les ventes reçues du robot pour ${scope}.` },
  { key: 'canManageSales', label: 'Gérer les ventes', hint: (scope) => `Retirer une vente saisie par erreur, l’attribuer au bon agent ou la commenter, pour ${scope}, comme un administrateur : tout est inscrit au journal.` },
];

const NONE: Rights = { canEditAgents: false, canCorrect: false, canPublish: false, canManageTeams: false, canViewSales: false, canManageSales: false };
const toDraft = (user: Responsable): Draft => ({ activities: user.activities, teamIds: user.teamIds, leading: [] });
const initials = (name: string) => name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

function summary(user: Responsable, activities: Activity[]) {
  if (user.activities.length === 0) return 'Aucune activité';
  return user.activities
    .map((grant) => {
      const activity = activities.find((a) => a.id === grant.activityId);
      const leads = activity?.teams.filter((t) => user.teamIds.includes(t.id)) ?? [];
      return `${activity?.name} : ${leads.length ? `team leader de ${leads.map((t) => t.name).join(', ')}` : 'toute l’activité'}`;
    })
    .join(', ');
}

function NewResponsableDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (created: { id: number; name: string; matricule: string; password: string }) => void }) {
  const { toast } = useSession();
  const [matricule, setMatricule] = useState('');
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      if (!employee) {
        setEmployee(await api<Employee>(`/employees/${encodeURIComponent(matricule.trim())}`));
      } else {
        const { user, password } = await api<{ user: { id: number; name: string; matricule: string }; password: string }>('/access/responsables', { method: 'POST', json: { matricule } });
        onCreated({ ...user, password });
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setProblem(`Aucun employé avec le matricule ${matricule.trim().toUpperCase()}.`);
      else if (employee) toast((e as Error).message, 'bad');
      else setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Nommer un responsable"
      description="Cherchez la personne par son matricule : son compte est créé avec un mot de passe temporaire."
      onClose={onClose}
      onSubmit={submit}
      locked={busy}
      actions={
        <>
          <button type="button" className="btn btn-quiet" onClick={onClose} disabled={busy}>
            Annuler
          </button>
          <button className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>
            {busy ? <Loader size={16} /> : <Icon name={employee ? 'plus' : 'search'} size={16} />}
            {busy ? (employee ? 'Création…' : 'Recherche…') : employee ? 'Créer son compte' : 'Rechercher'}
          </button>
        </>
      }
    >
      <label className="field">
        <span>Matricule dans l&apos;annuaire</span>
        <input
          className="input"
          required
          minLength={3}
          maxLength={32}
          autoFocus
          placeholder="EMP-10000"
          value={matricule}
          onChange={(e) => {
            setMatricule(e.target.value);
            setEmployee(null);
            setProblem(null);
          }}
        />
      </label>
      {problem && <p className="manage-note" role="alert">{problem}</p>}
      {employee && (
        <div className="person-preview">
          <strong>{employee.workName ?? employee.fullName}</strong>
          <span>{employee.jobTitle ?? 'Poste non renseigné'}</span>
          <span className={styles.wrap}>{employee.email ?? 'Pas d’email dans l’annuaire'}</span>
        </div>
      )}
    </Dialog>
  );
}

interface Props {
  activity: string | null;
  onActivity: (slug: string | null) => void;
  onDirty: (dirty: boolean) => void;
}

export function AccessTab({ activity, onActivity, onDirty }: Props) {
  const { toast } = useSession();
  const { confirm, dialog } = useConfirm();
  const [data, setData] = useState<AccessOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<{ name: string; matricule: string; password: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setError(null);
    return api<AccessOverview>('/access').then((next) => (setData(next), next)).catch((e) => (setError(e.message), null));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const filter = data?.activities.find((a) => a.slug === activity) ?? null;
  const selected = data?.users.find((u) => u.id === selectedId) ?? null;

  const dirty = useMemo(() => {
    if (!selected || !draft) return false;
    const key = (d: Pick<Draft, 'activities' | 'teamIds'>) =>
      JSON.stringify([
        [...d.activities].sort((a, b) => a.activityId - b.activityId).map((a) => [a.activityId, a.canEditAgents, a.canCorrect, a.canPublish, a.canManageTeams, a.canViewSales, a.canManageSales]),
        [...d.teamIds].sort((a, b) => a - b),
      ]);
    return key(draft) !== key(selected) || draft.leading.length > 0;
  }, [selected, draft]);

  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, onDirty]);

  function open(user: Responsable) {
    setSelectedId(user.id);
    setDraft(toDraft(user));
    // On a phone the editor sits below the list.
    if (window.matchMedia('(max-width: 960px)').matches) requestAnimationFrame(() => document.getElementById('access-editor')?.scrollIntoView({ behavior: 'smooth' }));
  }

  async function pick(user: Responsable) {
    if (user.id === selectedId) return;
    if (dirty && !(await confirm({ title: 'Abandonner les modifications ?', body: `Les droits de ${selected?.name} ne sont pas enregistrés.`, action: 'Abandonner', danger: true }))) return;
    open(user);
  }

  const visible = (data?.users ?? []).filter(
    (u) => `${u.name} ${u.matricule} ${u.email}`.toLowerCase().includes(query.trim().toLowerCase()) && (!filter || u.activities.some((a) => a.activityId === filter.id)),
  );

  const toggleActivity = (item: Activity) =>
    setDraft((d) => {
      if (!d) return d;
      if (d.activities.some((a) => a.activityId === item.id)) {
        const teams = item.teams.map((t) => t.id);
        return { activities: d.activities.filter((a) => a.activityId !== item.id), teamIds: d.teamIds.filter((id) => !teams.includes(id)), leading: d.leading.filter((id) => id !== item.id) };
      }
      return { ...d, activities: [...d.activities, { activityId: item.id, ...NONE }] };
    });

  const setScope = (item: Activity, leader: boolean) =>
    setDraft((d) => {
      if (!d) return d;
      const teams = item.teams.map((t) => t.id);
      return leader
        ? { ...d, leading: d.teamIds.some((id) => teams.includes(id)) ? d.leading : [...d.leading, item.id] }
        : { ...d, teamIds: d.teamIds.filter((id) => !teams.includes(id)), leading: d.leading.filter((id) => id !== item.id) };
    });

  const toggleTeam = (item: Activity, teamId: number) =>
    setDraft((d) => {
      if (!d) return d;
      const teamIds = d.teamIds.includes(teamId) ? d.teamIds.filter((id) => id !== teamId) : [...d.teamIds, teamId];
      const hasTeam = item.teams.some((t) => teamIds.includes(t.id));
      return { ...d, teamIds, leading: hasTeam ? d.leading.filter((id) => id !== item.id) : [...new Set([...d.leading, item.id])] };
    });

  // Managing the sales includes reading them: the two switches follow each other.
  const toggleRight = (activityId: number, right: keyof Rights) =>
    setDraft((d) => d && {
      ...d,
      activities: d.activities.map((a) => {
        if (a.activityId !== activityId) return a;
        const next = { ...a, [right]: !a[right] };
        if (right === 'canManageSales' && next.canManageSales) next.canViewSales = true;
        if (right === 'canViewSales' && !next.canViewSales) next.canManageSales = false;
        return next;
      }),
    });

  async function save() {
    if (!selected || !draft) return;
    setSaving(true);
    try {
      await api(`/access/${selected.id}`, { method: 'PUT', json: { activities: draft.activities, teamIds: draft.teamIds } });
      toast('Droits enregistrés');
      const next = await load();
      const user = next?.users.find((u) => u.id === selected.id);
      if (user) setDraft(toDraft(user));
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {error && (
        <EmptyState framed tone="error" icon="warning" title="Les responsables n’ont pas pu être chargés" action={<button type="button" className="btn" onClick={() => void load()}>Réessayer</button>}>
          {error}
        </EmptyState>
      )}
      {!data && !error && <PanelLoader label="Chargement des responsables…" />}

      {data && (
        <div className={styles.access}>
          <section className={`panel ${styles.list}`}>
            <div className={styles.listTools}>
              <div className={styles.listHead}>
                <strong>
                  {visible.length} responsable{visible.length > 1 ? 's' : ''}
                </strong>
                <button type="button" className="btn btn-primary btn-small" onClick={() => setAdding(true)}>
                  <Icon name="plus" size={15} />
                  Nommer
                </button>
              </div>
              <SearchField value={query} onChange={setQuery} placeholder="Rechercher" label="Rechercher un responsable" />
              {data.activities.length > 1 && (
                <select className="select" aria-label="Filtrer par activité" value={filter?.slug ?? ''} onChange={(e) => onActivity(e.target.value || null)}>
                  <option value="">Toutes les activités</option>
                  {data.activities.map((a) => (
                    <option key={a.id} value={a.slug}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className={styles.people}>
              {visible.map((user) => (
                <button key={user.id} type="button" className={styles.person} aria-current={user.id === selectedId} onClick={() => pick(user)}>
                  <span className="avatar" aria-hidden>
                    {initials(user.name)}
                  </span>
                  <span className={styles.personText}>
                    <strong>
                      <span>{user.name}</span>
                      {!user.active && <span className="tag tag-bad tag-plain">Désactivé</span>}
                    </strong>
                    <small title={summary(user, data.activities)}>{summary(user, data.activities)}</small>
                  </span>
                  <Icon name="chevronRight" size={16} className="faint" />
                </button>
              ))}
              {visible.length === 0 && (
                <EmptyState compact icon={query || filter ? 'search' : 'users'} title={query || filter ? 'Aucun responsable trouvé' : 'Aucun responsable'}>
                  {query || filter ? 'Changez la recherche ou le filtre d’activité.' : 'Nommez le premier responsable pour lui ouvrir des activités.'}
                </EmptyState>
              )}
            </div>
          </section>

          <section className="panel" id="access-editor" aria-busy={saving || undefined}>
            {!selected || !draft ? (
              <EmptyState icon="user" title="Choisissez un responsable">
                Ouvrez-lui des activités et choisissez ce qu&apos;il peut y faire.
              </EmptyState>
            ) : (
              <div className={styles.editor}>
                <header className={styles.who}>
                  <span className="avatar" aria-hidden>
                    {initials(selected.name)}
                  </span>
                  <div className={styles.whoText}>
                    <h2>{selected.name}</h2>
                    <p>
                      {selected.matricule} · {selected.email}
                    </p>
                  </div>
                  {!selected.active && <span className="tag tag-bad">Désactivé</span>}
                </header>

                {data.activities.map((item) => {
                  const grant = draft.activities.find((a) => a.activityId === item.id);
                  const hasTeam = item.teams.some((t) => draft.teamIds.includes(t.id));
                  const leader = hasTeam || draft.leading.includes(item.id);
                  const scope = leader ? 'ses équipes' : 'toute l’activité';
                  return (
                    <div key={item.id} className={styles.card} data-open={Boolean(grant)}>
                      <div className={styles.cardHead}>
                        <strong>{item.name}</strong>
                        <small>{grant ? (leader ? 'Team leader' : 'Responsable de l’activité') : 'Pas d’accès'}</small>
                        <button type="button" className="switch" role="switch" aria-checked={Boolean(grant)} aria-label={`Accès à ${item.name}`} onClick={() => toggleActivity(item)} />
                      </div>
                      {grant && (
                        <div className={styles.cardBody}>
                          <div className={styles.scopeRow}>
                            <div className="segmented" role="group" aria-label={`Responsabilité sur ${item.name}`}>
                              <button type="button" aria-pressed={!leader} onClick={() => setScope(item, false)}>
                                Toute l&apos;activité
                              </button>
                              <button type="button" aria-pressed={leader} onClick={() => setScope(item, true)}>
                                Team leader
                              </button>
                            </div>
                            {leader && (
                              <div className="chips" role="group" aria-label={`Équipes de ${item.name}`}>
                                {item.teams.map((t) => (
                                  <button type="button" key={t.id} className="chip" aria-pressed={draft.teamIds.includes(t.id)} onClick={() => toggleTeam(item, t.id)}>
                                    {t.name}
                                  </button>
                                ))}
                              </div>
                            )}
                            {leader && !hasTeam && <span className="manage-note">Choisissez au moins une équipe.</span>}
                          </div>
                          <div className={styles.rights}>
                            {RIGHTS.map((right) => (
                              <button
                                key={right.key}
                                type="button"
                                role="switch"
                                aria-checked={grant[right.key]}
                                className={`toggle ${styles.right}`}
                                onClick={() => toggleRight(item.id, right.key)}
                              >
                                <span className="switch" aria-hidden />
                                <span className={styles.rightText}>
                                  {right.label}
                                  <small>{right.hint(scope)}</small>
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {dirty && (
                  <div className={styles.savebar}>
                    <span>Modifications non enregistrées</span>
                    <button type="button" className="btn btn-quiet" disabled={saving} onClick={() => setDraft(toDraft(selected))}>
                      Annuler
                    </button>
                    <button type="button" className="btn btn-primary" disabled={saving || draft.leading.length > 0} aria-busy={saving || undefined} onClick={save}>
                      {saving ? <Loader size={16} /> : <Icon name="check" size={16} />}
                      {saving ? 'Enregistrement…' : 'Enregistrer'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {adding && (
        <NewResponsableDialog
          onClose={() => setAdding(false)}
          onCreated={async ({ id, password, ...user }) => {
            setAdding(false);
            setCreated({ ...user, password });
            const next = await load();
            const added = next?.users.find((u) => u.id === id);
            if (added) open(added);
          }}
        />
      )}

      {created && (
        <Dialog
          title={`Compte créé pour ${created.name}`}
          description={`Matricule ${created.matricule}. Transmettez ce mot de passe temporaire : il ne sera plus affiché, et il faudra le remplacer à la première connexion.`}
          onClose={() => setCreated(null)}
          actions={
            <>
              <button type="button" className="btn" onClick={() => navigator.clipboard?.writeText(created.password).then(() => toast('Mot de passe copié'), () => toast(created.password))}>
                <Icon name="copy" size={16} />
                Copier
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setCreated(null)}>
                J&apos;ai noté le mot de passe
              </button>
            </>
          }
        >
          <div className="code-reveal">{created.password}</div>
        </Dialog>
      )}
      {dialog}
    </>
  );
}

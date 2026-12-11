'use client';

import { isAdminRole } from '@/lib/roles';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useConfirm } from '@/components/manage/useConfirm';
import { Drawer, EmptyState, Icon, Loader, SearchField } from '@/components/ui';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Agent, Team } from '@/lib/types';
import { AgentFields, emptyAgentDraft } from './AgentFields';
import styles from './AgentsDrawer.module.css';

interface Props {
  slug: string;
  activityName: string;
  onClose: () => void;
  onChanged: () => void;
}

// Admins choose who appears in the point prod: active/inactive, edit identities, delete (logically) and restore.
export function AgentsDrawer({ slug, activityName, onClose, onChanged }: Props) {
  const { me, toast } = useSession();
  const { confirm, dialog } = useConfirm();
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Agent | null>(null);
  const [importing, setImporting] = useState(false);
  /** The agent whose request (show/hide, restore, delete, save) is running. */
  const [busyId, setBusyId] = useState<number | null>(null);
  // While the deletion confirm is open, Escape and the scrim belong to it, not to the drawer.
  const confirming = useRef(false);

  const load = useCallback(() => {
    api<Agent[]>(`/activities/${slug}/agents?deleted=${showDeleted}`).then(setAgents).catch((e) => toast(e.message, 'bad'));
  }, [slug, showDeleted, toast]);

  useEffect(load, [load]);

  const close = useCallback(() => {
    if (!confirming.current) onClose();
  }, [onClose]);

  async function act(agentId: number, promise: Promise<unknown>, message: string) {
    setBusyId(agentId);
    try {
      await promise;
      toast(message);
      load();
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(agent: Agent) {
    confirming.current = true;
    const ok = await confirm({
      title: `Supprimer ${agent.fullName} ?`,
      body: 'Cet agent disparaît du point prod. Ses ventes restent enregistrées et il peut être restauré depuis « Voir les supprimés ».',
      action: 'Supprimer',
      danger: true,
    });
    confirming.current = false;
    if (ok) act(agent.id, api(`/activities/${slug}/agents/${agent.id}`, { method: 'DELETE' }).then(() => setEditing(null)), `${agent.fullName} supprimé`);
  }

  const q = query.trim().toLowerCase();
  const visible = (agents ?? []).filter((a) => !q || `${a.fullName} ${a.email ?? ''} ${a.salesforceName ?? ''} ${a.matricule ?? ''} ${isAdminRole(me?.role) ? a.agentEloquant ?? '' : ''}`.toLowerCase().includes(q));
  const active = (agents ?? []).filter((a) => a.status === 'ACTIVE' && !a.deletedAt).length;

  return (
    <>
      <Drawer
        title={`Agents ${activityName}`}
        description={agents
          ? `${active} affiché${active > 1 ? 's' : ''} dans le point prod. Les agents inactifs ou supprimés n’y apparaissent plus ; leurs ventes restent enregistrées.`
          : 'Les agents inactifs ou supprimés n’apparaissent plus dans le point prod ; leurs ventes restent enregistrées.'}
        onClose={close}
        tools={<>
          <SearchField className="grow" value={query} onChange={setQuery} placeholder="Rechercher un agent" />
          <button type="button" role="switch" aria-checked={showDeleted} className="toggle" onClick={() => setShowDeleted((v) => !v)}>
            <span className="switch" aria-hidden />
            Voir les supprimés
          </button>
          <button type="button" className={`btn btn-small${importing ? '' : ' btn-primary'}`} aria-expanded={importing} aria-controls="agent-creation" onClick={() => setImporting((v) => !v)}>
            <Icon name={importing ? 'close' : 'plus'} size={16} />
            {importing ? 'Fermer l’ajout' : 'Ajouter des agents'}
          </button>
        </>}
      >
        {importing && (
          <AgentCreation
            slug={slug}
            onDone={() => {
              load();
              onChanged();
            }}
          />
        )}
        {agents === null ? (
          <Loader page size={44} label="Chargement des agents…" />
        ) : visible.length === 0 ? (
          <EmptyState compact icon={q ? 'search' : 'users'} title={q ? `Aucun agent ne correspond à « ${query} »` : showDeleted ? 'Aucun agent supprimé' : 'Aucun agent'}>
            {q ? 'Cherchez par nom, matricule ou email.' : 'Ajoutez des agents ou attendez que le robot en crée à la prochaine extraction.'}
          </EmptyState>
        ) : visible.map((agent) => {
          const deleted = Boolean(agent.deletedAt);
          const on = agent.status === 'ACTIVE' && !deleted;
          const open = editing?.id === agent.id;
          const busy = busyId === agent.id;
          const facts = [
            agent.matricule ?? 'sans matricule',
            agent.email ?? 'sans email Diabolocom',
            `${agent._count.sales} vente${agent._count.sales > 1 ? 's' : ''}`,
            ...(isAdminRole(me?.role) && agent.agentEloquant ? [`Eloquant : ${agent.agentEloquant}`] : []),
            ...(deleted ? ['supprimé'] : []),
          ];
          return (
            <div key={agent.id}>
              <div className={styles.row} data-off={!on} aria-busy={busy || undefined}>
                <div>
                  <strong>{agent.fullName}</strong>
                  <small title={facts.join(' · ')}>{facts.join(' · ')}</small>
                </div>
                <div className={styles.actions}>
                  {deleted ? (
                    <button type="button" className="btn btn-quiet btn-small" disabled={busyId !== null} aria-busy={busy || undefined} onClick={() => act(agent.id, api(`/activities/${slug}/agents/${agent.id}/restore`, { method: 'POST' }), `${agent.fullName} restauré`)}>
                      {busy ? <Loader size={14} /> : <Icon name="restore" size={16} />}
                      Restaurer
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="switch"
                        role="switch"
                        aria-checked={on}
                        disabled={busyId !== null}
                        aria-label={on ? `Masquer ${agent.fullName}` : `Afficher ${agent.fullName}`}
                        title={on ? 'Affiché dans le point prod' : 'Masqué du point prod'}
                        onClick={() =>
                          act(
                            agent.id,
                            api(`/activities/${slug}/agents/${agent.id}`, { method: 'PATCH', json: { status: on ? 'INACTIVE' : 'ACTIVE' } }),
                            on ? `${agent.fullName} masqué du point prod` : `${agent.fullName} affiché dans le point prod`,
                          )
                        }
                      />
                      <button type="button" className="icon-btn" title={open ? 'Fermer' : 'Modifier'} aria-label={`Modifier ${agent.fullName}`} aria-expanded={open} disabled={busy} onClick={() => setEditing(open ? null : agent)}>
                        {busy && !open ? <Loader size={16} /> : <Icon name={open ? 'close' : 'edit'} size={17} />}
                      </button>
                    </>
                  )}
                </div>
              </div>
              {open && (
                <AgentEditor
                  agent={agent}
                  onCancel={() => setEditing(null)}
                  onSave={(data) => act(agent.id, api(`/activities/${slug}/agents/${agent.id}`, { method: 'PATCH', json: data }).then(() => setEditing(null)), 'Agent enregistré')}
                  onDelete={() => remove(agent)}
                />
              )}
            </div>
          );
        })}
      </Drawer>
      {dialog}
    </>
  );
}

function AgentEditor({
  agent,
  onCancel,
  onSave,
  onDelete,
}: {
  agent: Agent;
  onCancel: () => void;
  onSave: (data: Partial<Agent>) => Promise<unknown>;
  onDelete: () => void;
}) {
  const { me } = useSession();
  const canSetEloquant = isAdminRole(me?.role);
  const [draft, setDraft] = useState({ fullName: agent.fullName, email: agent.email ?? '', salesforceName: agent.salesforceName ?? '', matricule: agent.matricule ?? '', agentEloquant: agent.agentEloquant ?? '' });
  const [busy, setBusy] = useState(false);

  return (
    <form
      className={styles.editor}
      aria-label={`Modifier ${agent.fullName}`}
      aria-busy={busy || undefined}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          await onSave({ fullName: draft.fullName.trim(), matricule: draft.matricule.trim() || null, email: draft.email.trim() || null, salesforceName: draft.salesforceName.trim() || null,
            ...(canSetEloquant ? { agentEloquant: draft.agentEloquant.trim() || null } : {}) });
        } finally { setBusy(false); }
      }}
    >
      <fieldset className="plain" disabled={busy}>
        <AgentFields value={draft} onChange={setDraft} canSetEloquant={canSetEloquant} />
      </fieldset>
      <div className={styles.editorFoot}>
        <button type="button" className="btn btn-quiet btn-danger btn-small" onClick={onDelete} disabled={busy}>
          <Icon name="trash" size={16} />
          Supprimer
        </button>
        <button type="button" className="btn btn-quiet btn-small" onClick={onCancel} disabled={busy}>
          Annuler
        </button>
        <button type="submit" className="btn btn-primary btn-small" disabled={busy} aria-busy={busy || undefined}>
          {busy ? <Loader size={14} /> : <Icon name="check" size={14} />}
          {busy ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>
    </form>
  );
}

interface ImportResult {
  created: string[];
  existing: { name: string; agent: string; hidden: boolean }[];
}

function AgentCreation({ slug, onDone }: { slug: string; onDone: () => void }) {
  const [multiple, setMultiple] = useState(false);
  return (
    <section id="agent-creation" aria-label="Création des agents">
      <div className="drawer-tools">
        <div className="segmented" role="group" aria-label="Nombre d’agents à ajouter">
          <button type="button" aria-pressed={!multiple} onClick={() => setMultiple(false)}>Un agent</button>
          <button type="button" aria-pressed={multiple} onClick={() => setMultiple(true)}>Plusieurs agents</button>
        </div>
      </div>
      {multiple ? <AgentImport slug={slug} onDone={onDone} /> : <AgentCreate slug={slug} onDone={onDone} />}
    </section>
  );
}

function AgentCreate({ slug, onDone }: { slug: string; onDone: () => void }) {
  const { me, toast } = useSession();
  const [draft, setDraft] = useState(emptyAgentDraft);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const canSetEloquant = isAdminRole(me?.role);
  useEffect(() => {
    let current = true;
    api<Team[]>('/teams').then(all => {
      if (!current) return;
      const mine = all.filter(team => team.activity.slug === slug);
      setTeams(mine); setTeamId(mine[0]?.id ?? null);
    }).catch(error => current && toast(error.message, 'bad'));
    return () => { current = false; };
  }, [slug, toast]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!teamId || busy) return;
    setBusy(true);
    try {
      await api(`/activities/${slug}/agents`, { method: 'POST', json: {
        teamId, fullName: draft.fullName.trim(), matricule: draft.matricule.trim() || null,
        email: draft.email.trim() || null, salesforceName: draft.salesforceName.trim() || null,
        ...(canSetEloquant ? { agentEloquant: draft.agentEloquant.trim() || null } : {}),
      } });
      toast('Agent ajouté'); setDraft(emptyAgentDraft()); onDone();
    } catch (error) { toast((error as Error).message, 'bad'); }
    finally { setBusy(false); }
  }

  return (
    <form className={styles.editor} aria-label="Ajouter un agent" aria-busy={busy || undefined} onSubmit={submit}>
      <fieldset className="plain" disabled={busy}>
        <AgentFields value={draft} onChange={setDraft} canSetEloquant={canSetEloquant} />
        <label className="field">
          <span>Équipe</span>
          <select className="select" required value={teamId ?? ''} onChange={event => setTeamId(Number(event.target.value))}>
            {!teams.length && <option value="">Aucune équipe disponible</option>}
            {teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select>
        </label>
      </fieldset>
      <div className="cluster-end">
        <button type="submit" className="btn btn-primary" disabled={busy || !teamId || draft.fullName.trim().length < 2} aria-busy={busy || undefined}>
          {busy ? <Loader size={16} /> : <Icon name="plus" size={16} />}
          {busy ? 'Ajout…' : 'Ajouter l’agent'}
        </button>
      </div>
    </form>
  );
}

// Structured team roster: agents not in the point prod yet are created and shown with zeros
// until the robot brings their leads and sales (matched by name, in either order).
function AgentImport({ slug, onDone }: { slug: string; onDone: () => void }) {
  const { toast } = useSession();
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState<number | null>(null);
  const [entries, setEntries] = useState(['']);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Team[]>('/teams')
      .then((all) => {
        const mine = all.filter((t) => t.activity.slug === slug);
        setTeams(mine);
        setTeamId(mine[0]?.id ?? null);
      })
      .catch((e) => toast(e.message, 'bad'));
  }, [slug, toast]);

  const names = entries.map(name => name.trim()).filter(Boolean);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!teamId || names.length === 0 || busy) return;
    setBusy(true);
    try {
      const res = await api<ImportResult>(`/activities/${slug}/agents/import`, { method: 'POST', json: { teamId, names } });
      setResult(res);
      setEntries(['']);
      toast(res.created.length ? `${res.created.length} agent(s) ajouté(s)` : 'Tous ces agents sont déjà présents');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  const hidden = result?.existing.filter((e) => e.hidden) ?? [];

  return (
    <form className={styles.editor} aria-label="Ajouter plusieurs agents" aria-busy={busy || undefined} onSubmit={submit}>
      <p className="note">Un champ par agent. Les agents déjà présents sont reconnus et ignorés.</p>
      {entries.map((name, index) => (
        <div key={index} className={styles.entry}>
          <label className="field">
            <span>Nom complet de l&apos;agent {index + 1}</span>
            <input className="input" value={name} minLength={2} disabled={busy} onChange={event => setEntries(values => values.map((value, i) => i === index ? event.target.value : value))} />
          </label>
          <button type="button" className="icon-btn" aria-label={`Retirer la ligne ${index + 1}`} title="Retirer la ligne" disabled={busy || entries.length === 1} onClick={() => setEntries(values => values.filter((_, i) => i !== index))}>
            <Icon name="close" size={16} />
          </button>
        </div>
      ))}
      <div className="cluster-between">
        <button type="button" className="btn btn-small" disabled={busy || entries.length >= 500} onClick={() => setEntries(values => [...values, ''])}>
          <Icon name="plus" size={14} />
          Ajouter une ligne
        </button>
        {teams.length > 1 && (
          <select className="select grow" aria-label="Équipe" value={teamId ?? ''} disabled={busy} onChange={(e) => setTeamId(Number(e.target.value))}>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="cluster-between">
        <span className="note">
          {names.length} nom{names.length > 1 ? 's' : ''}{teams.length === 1 ? ` · équipe ${teams[0].name}` : ''}
        </span>
        <button type="submit" className="btn btn-primary" disabled={busy || names.length === 0 || !teamId} aria-busy={busy || undefined}>
          {busy ? <Loader size={16} /> : <Icon name="plus" size={16} />}
          {busy ? 'Ajout…' : 'Ajouter'}
        </button>
      </div>
      {result && (
        <div className={styles.outcome} role="status">
          <span>
            <strong>{result.created.length} ajouté{result.created.length > 1 ? 's' : ''}</strong>
            {result.created.length ? ` : ${result.created.join(', ')}` : ''}
          </span>
          <span className="muted">{result.existing.length} déjà présent{result.existing.length > 1 ? 's' : ''}.</span>
          {hidden.length > 0 && (
            <span className="note-warn">
              Présents mais masqués ou supprimés : {hidden.map((h) => h.agent).join(', ')}. Réactivez-les dans la liste.
            </span>
          )}
        </div>
      )}
    </form>
  );
}

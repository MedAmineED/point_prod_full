'use client';

import { isAdminRole } from '@/lib/roles';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { accentOf, monogram } from '@/lib/accent';
import { useActivities } from '@/lib/activity-context';
import { publishingLabel } from '@/lib/publishing';
import { useSession } from '@/lib/session';
import type { ManageActivities, ManagedActivity } from '@/lib/types';
import { Dialog, EmptyState, Icon, Loader, PanelLoader } from '../ui';
import styles from './activities.module.css';
import { PublishingDialog } from './PublishingDialog';
import { useConfirm } from './useConfirm';

const announce = () => window.dispatchEvent(new Event('activities-changed'));


const plural = (n: number, word: string) => `${word}${n > 1 ? 's' : ''}`;

function ActivityDialog({ data, editing, onClose, onSaved }: { data: ManageActivities; editing: ManagedActivity | null; onClose: () => void; onSaved: (message: string) => void }) {
  const { toast } = useSession();
  const [name, setName] = useState(editing?.name ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [definition, setDefinition] = useState(data.definitions[0]?.key ?? '');
  const [firstTeam, setFirstTeam] = useState('Équipe 1');
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      if (editing) await api(`/manage/activities/${editing.id}`, { method: 'PATCH', json: { name, description } });
      else await api('/manage/activities', { method: 'POST', json: { name, description, definition, firstTeam } });
      onSaved(editing ? 'Activité enregistrée' : 'Activité créée');
    } catch (e) {
      toast((e as Error).message, 'bad');
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={editing ? `Modifier ${editing.name}` : 'Nouvelle activité'}
      description={editing ? 'Le calcul du point prod ne change plus après la création.' : 'Le calcul du point prod se choisit à la création et ne change plus ensuite.'}
      onClose={onClose} onSubmit={save} locked={saving}
      actions={<>
        <button type="button" className="btn btn-quiet" onClick={onClose} disabled={saving}>Annuler</button>
        <button className="btn btn-primary" disabled={saving} aria-busy={saving}>{saving && <Loader size={16} />}{editing ? 'Enregistrer' : 'Créer l’activité'}</button>
      </>}
    >
      <label className="field">
        <span>Nom</span>
        <input className="input" required minLength={2} maxLength={80} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>Description (facultative)</span>
        <input className="input" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      {!editing && (
        <>
          <label className="field">
            <span>Calcul du point prod</span>
            <select className="select" value={definition} onChange={(e) => setDefinition(e.target.value)}>
              {data.definitions.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Première équipe</span>
            <input className="input" required minLength={2} maxLength={80} value={firstTeam} onChange={(e) => setFirstTeam(e.target.value)} />
          </label>
        </>
      )}
    </Dialog>
  );
}

function ActivityCard({ activity, accent, busy, onOpen, onPatch, onEdit, onArchive, onPublishing }: {
  activity: ManagedActivity; accent: string; busy: boolean;
  onOpen: (tab: 'teams' | 'access', slug: string) => void;
  onPatch: (json: Partial<ManagedActivity>, message: string) => void;
  onEdit: () => void; onArchive: () => void;
  /** For admins, owners and IT: they choose how the point prod is published. */
  onPublishing?: () => void;
}) {
  const { toast } = useSession();
  const publicUrl = `/p/${activity.slug}`;
  const copy = () => {
    const url = `${window.location.origin}${publicUrl}`;
    navigator.clipboard?.writeText(url).then(() => toast('Lien copié'), () => toast(url));
  };
  return (
    <article className={`panel ${styles.card}`} data-accent={accent} data-test={activity.testMode || undefined} aria-busy={busy}>
      <div className={styles.head}>
        <span className={styles.tile} aria-hidden>{monogram(activity.name)}</span>
        <div className={styles.title}>
          <h2>
            {activity.name}
            {activity.testMode && <span className="tag tag-warn">Mode test</span>}
          </h2>
          <p>{activity.description || 'Aucune description'}</p>
        </div>
        <div className={styles.headActions}>
          <button type="button" className="icon-btn" title="Modifier" aria-label={`Modifier ${activity.name}`} onClick={onEdit}><Icon name="edit" /></button>
          <button type="button" className="icon-btn" title="Archiver" aria-label={`Archiver ${activity.name}`} onClick={onArchive}><Icon name="trash" /></button>
        </div>
      </div>
      {activity.runs === 0 && <p className={styles.note}>Le robot n’envoie encore rien pour cette activité : ses sources restent à configurer.</p>}

      <div className={styles.figures}>
        <button type="button" className={styles.figure} onClick={() => onOpen('teams', activity.slug)}><strong>{activity.teams}</strong>{plural(activity.teams, 'équipe')}</button>
        <button type="button" className={styles.figure} onClick={() => onOpen('teams', activity.slug)}><strong>{activity.agents}</strong>{plural(activity.agents, 'agent')}</button>
        <button type="button" className={styles.figure} onClick={() => onOpen('access', activity.slug)}><strong>{activity.responsables}</strong>{plural(activity.responsables, 'responsable')}</button>
      </div>

      <div className={styles.settings}>
        <button type="button" role="switch" className="toggle" aria-checked={activity.publicEnabled} disabled={busy} onClick={() => onPatch({ publicEnabled: !activity.publicEnabled }, activity.publicEnabled ? 'Lien public fermé' : 'Lien public ouvert')}>
          <span className="switch" aria-hidden />Lien public {activity.publicEnabled ? 'ouvert' : 'fermé'}
        </button>
        <button type="button" role="switch" className="toggle" aria-checked={Boolean(activity.testMode)} disabled={busy} onClick={() => onPatch({ testMode: !activity.testMode }, activity.testMode ? 'Mode test désactivé' : 'Mode test activé')}>
          <span className="switch" aria-hidden />Mode test {activity.testMode ? 'activé' : 'désactivé'}
        </button>
      </div>

      <div className={styles.publishing}>
        <Icon name="clock" size={16} />
        <span>Publication : <strong>{publishingLabel(activity.publishing)}</strong></span>
        {onPublishing && (
          <button type="button" className="icon-btn" title="Régler la publication" aria-label={`Régler la publication de ${activity.name}`} onClick={onPublishing}><Icon name="edit" size={16} /></button>
        )}
      </div>

      {activity.publicEnabled ? (
        <div className={styles.link}>
          <code>{publicUrl}</code>
          <button type="button" className="icon-btn" title="Copier le lien" aria-label={`Copier le lien public de ${activity.name}`} onClick={copy}><Icon name="copy" size={16} /></button>
          <a className="icon-btn" href={publicUrl} target="_blank" rel="noreferrer" title="Ouvrir le lien" aria-label={`Ouvrir le lien public de ${activity.name}`}><Icon name="external" size={16} /></a>
        </div>
      ) : <div className={styles.foot} />}
    </article>
  );
}

export function ActivitiesTab({ onOpen }: { onOpen: (tab: 'teams' | 'access', slug: string) => void }) {
  const { toast, me } = useSession();
  // Admins, owners and IT choose how each point prod is published.
  const canSetPublishing = isAdminRole(me?.role) || me?.role === 'SUPERADMIN';
  const [publishingFor, setPublishingFor] = useState<ManagedActivity | null>(null);
  const { confirm, dialog } = useConfirm();
  const [data, setData] = useState<ManageActivities | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  // Same colour as in the sidebar: the order of the activities list (oldest first).
  const { activities: ordered } = useActivities();
  const slugs = ordered?.map((a) => a.slug) ?? [];
  const [editor, setEditor] = useState<{ editing: ManagedActivity | null } | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<ManageActivities>('/manage/activities').then(setData).catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function patch(activity: ManagedActivity, json: Partial<ManagedActivity>, message: string) {
    setBusyId(activity.id);
    try {
      await api(`/manage/activities/${activity.id}`, { method: 'PATCH', json });
      toast(message);
      announce();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusyId(null);
      load();
    }
  }

  async function archive(activity: ManagedActivity) {
    const ok = await confirm({
      title: `Archiver ${activity.name} ?`,
      body: 'Elle disparaît du tableau de bord et son lien public ne répond plus. Son historique est conservé et vous pourrez la réactiver.',
      action: 'Archiver',
      danger: true,
    });
    if (ok) patch(activity, { active: false }, 'Activité archivée');
  }

  const running = data?.activities.filter((a) => a.active) ?? [];
  const archived = data?.activities.filter((a) => !a.active) ?? [];

  return (
    <>
      <div className="tab-toolbar">
        <p className="muted">{data ? `${running.length} ${plural(running.length, 'activité')} en cours` : ' '}</p>
        <button className="btn btn-primary" onClick={() => setEditor({ editing: null })} disabled={!data}>
          <Icon name="plus" size={16} />Nouvelle activité
        </button>
      </div>

      {error ? (
        <EmptyState framed tone="error" icon="warning" title="Les activités n’ont pas pu être chargées" action={<button type="button" className="btn" onClick={load}>Réessayer</button>}>{error}</EmptyState>
      ) : !data ? (
        <PanelLoader label="Chargement des activités…" />
      ) : running.length === 0 ? (
        <EmptyState framed icon="layers" title="Aucune activité en cours" action={<button type="button" className="btn btn-primary" onClick={() => setEditor({ editing: null })}>Nouvelle activité</button>}>
          Créez la première pour y ajouter ses équipes et ses responsables.
        </EmptyState>
      ) : (
        <div className={styles.grid}>
          {running.map((activity) => (
            <ActivityCard key={activity.id} activity={activity} accent={accentOf(activity.slug, slugs)} busy={busyId === activity.id} onOpen={onOpen}
              onPatch={(json, message) => patch(activity, json, message)} onEdit={() => setEditor({ editing: activity })} onArchive={() => archive(activity)}
              onPublishing={canSetPublishing ? () => setPublishingFor(activity) : undefined} />
          ))}
        </div>
      )}

      {archived.length > 0 && (
        <section className={`panel ${styles.archived}`} aria-labelledby="archived-title">
          <div className="panel-head"><h2 id="archived-title">Archivées</h2></div>
          {archived.map((activity) => (
            <div key={activity.id} className={styles.archivedRow}>
              <span>{activity.name}</span>
              <button type="button" className="btn btn-small" disabled={busyId === activity.id} aria-busy={busyId === activity.id} onClick={() => patch(activity, { active: true }, 'Activité réactivée')}>
                {busyId === activity.id ? <Loader size={14} /> : <Icon name="restore" size={15} />}Réactiver
              </button>
            </div>
          ))}
        </section>
      )}

      {editor && data && (
        <ActivityDialog data={data} editing={editor.editing} onClose={() => setEditor(null)}
          onSaved={(message) => { toast(message); setEditor(null); load(); announce(); }} />
      )}
      {publishingFor && (
        <PublishingDialog activity={publishingFor} onClose={() => setPublishingFor(null)} onSaved={() => { setPublishingFor(null); load(); }} />
      )}
      {dialog}
    </>
  );
}

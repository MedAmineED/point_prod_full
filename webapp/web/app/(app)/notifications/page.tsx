'use client';

import { useCallback, useEffect, useState } from 'react';
import { useConfirm } from '@/components/manage/useConfirm';
import { Dialog, EmptyState, Icon, Loader, PageHeader, PanelLoader } from '@/components/ui';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { NotificationRecipient } from '@/lib/types';
import styles from './notifications.module.css';

type EventKey = 'onSuccess' | 'onPartial' | 'onFailure' | 'onPointProd';
/** null = every activity, including future ones; [] = none. */
type Scope = string[] | null;
interface ActivityChoice { slug: string; name: string; active: boolean }

const EVENTS: { key: EventKey; label: string; help: string }[] = [
  { key: 'onSuccess', label: 'Extraction réussie', help: 'Le robot a tout récupéré.' },
  { key: 'onPartial', label: 'Extraction partielle', help: 'Une ou plusieurs sources ont échoué.' },
  { key: 'onFailure', label: 'Échec, incidents', help: 'Run en échec, ou robot qui ne tourne plus.' },
  { key: 'onPointProd', label: 'Point prod publié', help: 'Le tableau complet, à chaque publication.' },
];

const DEFAULT_EVENTS: Record<EventKey, boolean> = { onSuccess: true, onPartial: true, onFailure: true, onPointProd: false };

// The API blocks malformed stored scopes from delivery; the editor shows them as "no activity".
function displayScope(value: unknown): Scope {
  if (value === null) return null;
  return Array.isArray(value) && value.length <= 100 && value.every((slug) => typeof slug === 'string' && slug.length > 0 && slug.length <= 100) ? value : [];
}

/**
 * Which activities an address follows, as chips: "Toutes" (now and in the future) or a pick.
 * Unticking an activity while on "Toutes" keeps every other one; ticking the last missing one is
 * still an explicit list, so a future activity will not be sent to it.
 */
function ScopeChips({ value, activities, disabled, onChange }: { value: Scope; activities: ActivityChoice[]; disabled?: boolean; onChange: (scope: Scope) => void }) {
  const all = value === null;
  const selected = (slug: string) => all || value.includes(slug);
  const toggle = (slug: string) => {
    if (all) return onChange(activities.filter((a) => a.active && a.slug !== slug).map((a) => a.slug));
    onChange(selected(slug) ? value.filter((s) => s !== slug) : [...value, slug]);
  };
  const unknown = value?.filter((slug) => !activities.some((a) => a.slug === slug)) ?? [];
  return (
    <div className={styles.scope}>
      <div className="chips" role="group" aria-label="Activités concernées">
        <button type="button" className="chip" aria-pressed={all} disabled={disabled} onClick={() => onChange(null)}>Toutes</button>
        {activities.filter((a) => a.active || selected(a.slug)).map((activity) => (
          <button key={activity.slug} type="button" className="chip" aria-pressed={selected(activity.slug)} disabled={disabled} onClick={() => toggle(activity.slug)}>
            {activity.name}{!activity.active && <span className="faint"> (archivée)</span>}
          </button>
        ))}
      </div>
      {all && <span className={styles.scopeHint}>Y compris les futures activités.</span>}
      {value?.length === 0 && <span className={`tag tag-warn ${styles.scopeWarn}`}>Aucun envoi</span>}
      {unknown.length > 0 && <span className={`tag tag-warn ${styles.scopeWarn}`}>Activité introuvable : {unknown.join(', ')}</span>}
    </div>
  );
}

function EventToggles({ value, disabled, onChange }: { value: Record<EventKey, boolean>; disabled?: boolean; onChange: (key: EventKey, on: boolean) => void }) {
  return (
    <div className={styles.events}>
      {EVENTS.map((event) => (
        <button key={event.key} type="button" role="switch" className="toggle" aria-checked={value[event.key]} aria-label={event.label} disabled={disabled} title={event.help} onClick={() => onChange(event.key, !value[event.key])}>
          <span className="switch" aria-hidden />
          {event.label}
        </button>
      ))}
    </div>
  );
}

function RecipientRow({ recipient, activities, onUpdate, onRemove }: {
  recipient: NotificationRecipient; activities: ActivityChoice[];
  onUpdate: (recipient: NotificationRecipient, patch: Partial<NotificationRecipient>) => Promise<void>;
  onRemove: (recipient: NotificationRecipient) => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const run = async (task: Promise<void>) => {
    setPending(true);
    try { await task; } finally { setPending(false); }
  };
  const events = Object.fromEntries(EVENTS.map((e) => [e.key, recipient[e.key]])) as Record<EventKey, boolean>;
  const silent = recipient.activitySlugs?.length === 0 || !EVENTS.some((e) => recipient[e.key]);

  return (
    <li className={styles.row} aria-busy={pending}>
      <div className={styles.address}>
        <strong>{recipient.email}</strong>
        <small>{pending ? <Loader size={12} /> : silent ? 'Ne reçoit rien pour l’instant' : 'Reçoit les emails cochés'}</small>
      </div>
      <ScopeChips value={recipient.activitySlugs} activities={activities} disabled={pending} onChange={(scope) => void run(onUpdate(recipient, { activitySlugs: scope }))} />
      <EventToggles value={events} disabled={pending} onChange={(key, on) => void run(onUpdate(recipient, { [key]: on }))} />
      <button type="button" className={`icon-btn ${styles.remove}`} disabled={pending} aria-label={`Retirer ${recipient.email}`} title="Retirer" onClick={() => void run(onRemove(recipient))}>
        <Icon name="trash" />
      </button>
    </li>
  );
}

function AddRecipientDialog({ activities, onClose, onAdded }: { activities: ActivityChoice[]; onClose: () => void; onAdded: (created: NotificationRecipient) => void }) {
  const { toast } = useSession();
  const [email, setEmail] = useState('');
  const [scope, setScope] = useState<Scope>(null);
  const [events, setEvents] = useState(DEFAULT_EVENTS);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      onAdded(await api<NotificationRecipient>('/notification-recipients', { method: 'POST', json: { email, activitySlugs: scope, ...events } }));
    } catch (e) {
      toast((e as Error).message, 'bad');
      setSaving(false);
    }
  }

  return (
    <Dialog
      title="Ajouter une adresse"
      description="Elle recevra les emails cochés pour les activités choisies. Tout se modifie ensuite depuis la liste."
      onClose={onClose} onSubmit={submit} locked={saving} size="l"
      actions={<>
        <button type="button" className="btn btn-quiet" onClick={onClose} disabled={saving}>Annuler</button>
        <button className="btn btn-primary" disabled={saving} aria-busy={saving}>{saving ? <Loader size={16} /> : <Icon name="plus" size={16} />}{saving ? 'Ajout…' : 'Ajouter'}</button>
      </>}
    >
      <label className="field">
        <span>Adresse email</span>
        <input className="input" type="email" required autoFocus value={email} placeholder="prenom.nom@nrjcallcenter.com" onChange={(event) => setEmail(event.target.value)} />
      </label>
      <div className="field">
        <span>Activités concernées</span>
        <ScopeChips value={scope} activities={activities} onChange={setScope} />
      </div>
      <div className="field">
        <span>Emails envoyés</span>
        <EventToggles value={events} onChange={(key, on) => setEvents((current) => ({ ...current, [key]: on }))} />
      </div>
    </Dialog>
  );
}

export default function NotificationsPage() {
  const { toast } = useSession();
  const { confirm, dialog } = useConfirm();
  const [recipients, setRecipients] = useState<NotificationRecipient[] | null>(null);
  const [activities, setActivities] = useState<ActivityChoice[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [addresses, catalog] = await Promise.all([
        api<NotificationRecipient[]>('/notification-recipients'),
        api<{ activities: ActivityChoice[] }>('/manage/activities'),
      ]);
      setRecipients(addresses.map((address) => ({ ...address, activitySlugs: displayScope(address.activitySlugs) })));
      setActivities(catalog.activities);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function update(recipient: NotificationRecipient, patch: Partial<NotificationRecipient>) {
    try {
      const updated = await api<NotificationRecipient>(`/notification-recipients/${recipient.id}`, { method: 'PATCH', json: patch });
      setRecipients((current) => current?.map((address) => (address.id === updated.id ? { ...updated, activitySlugs: displayScope(updated.activitySlugs) } : address)) ?? null);
    } catch (e) { toast((e as Error).message, 'bad'); }
  }

  async function remove(recipient: NotificationRecipient) {
    const ok = await confirm({ title: `Retirer ${recipient.email} ?`, body: 'Cette adresse ne recevra plus aucune notification. Vous pourrez la rajouter à tout moment.', action: 'Retirer', danger: true });
    if (!ok) return;
    try {
      await api(`/notification-recipients/${recipient.id}`, { method: 'DELETE' });
      setRecipients((current) => current?.filter((address) => address.id !== recipient.id) ?? null);
      toast('Adresse retirée');
    } catch (e) { toast((e as Error).message, 'bad'); }
  }

  const count = recipients?.length ?? 0;

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Qui reçoit quoi : résultats du robot, incidents et point prod publié, par activité. Chaque changement est enregistré aussitôt."
        actions={<button type="button" className="btn btn-primary" onClick={() => setAdding(true)} disabled={!recipients}><Icon name="plus" size={16} />Ajouter une adresse</button>}
      />

      {error ? (
        <EmptyState framed tone="error" icon="warning" title="Les destinataires n’ont pas pu être chargés" action={<button type="button" className="btn" onClick={() => void load()}>Réessayer</button>}>{error}</EmptyState>
      ) : !recipients ? (
        <PanelLoader label="Chargement des destinataires…" />
      ) : recipients.length === 0 ? (
        <EmptyState framed icon="bell" title="Personne ne reçoit encore d’email" action={<button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Ajouter une adresse</button>}>
          Ajoutez une adresse, puis choisissez ses activités et les emails qu’elle reçoit.
        </EmptyState>
      ) : (
        <section className="panel" aria-label="Destinataires">
          <div className="panel-head">
            <h2>{count} adresse{count > 1 ? 's' : ''}</h2>
            <p>Cliquez une activité pour l’inclure ou l’exclure ; « Toutes » suit aussi les activités à venir.</p>
          </div>
          <div className={styles.columns} aria-hidden>
            <span>Adresse</span><span>Activités</span><span>Emails envoyés</span><span />
          </div>
          <ul className={styles.list}>
            {recipients.map((recipient) => <RecipientRow key={recipient.id} recipient={recipient} activities={activities} onUpdate={update} onRemove={remove} />)}
          </ul>
        </section>
      )}

      {adding && (
        <AddRecipientDialog activities={activities} onClose={() => setAdding(false)} onAdded={(created) => {
          setRecipients((current) => [...(current ?? []), { ...created, activitySlugs: displayScope(created.activitySlugs) }].sort((a, b) => a.email.localeCompare(b.email)));
          setAdding(false);
          toast('Adresse ajoutée');
        }} />
      )}
      {dialog}
    </>
  );
}

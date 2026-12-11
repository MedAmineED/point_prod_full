'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { ManagedActivity, PublishMode } from '@/lib/types';
import { Dialog, Icon, Loader } from '../ui';
import styles from './activities.module.css';

const MAX_TIMES = 12;
const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));
const MINUTES = Array.from({ length: 12 }, (_, m) => String(m * 5).padStart(2, '0'));
/** Production days: the times apply every one of them (Sunday excluded, see the API's PRODUCTION_DAYS). */
const WEEK = [['Lun', true], ['Mar', true], ['Mer', true], ['Jeu', true], ['Ven', true], ['Sam', true], ['Dim', false]] as const;

const MODES: { mode: PublishMode; title: string; text: string }[] = [
  { mode: 'MANUAL', title: 'Manuelle', text: 'Le point prod n’est publié que lorsqu’un admin ou un owner clique sur Publier.' },
  { mode: 'SCHEDULED', title: 'Aux heures choisies', text: 'Publié du lundi au samedi à chaque heure choisie, avec les derniers chiffres reçus du robot.' },
  { mode: 'AUTO', title: 'Automatique', text: 'Publié du lundi au samedi après chaque passage du robot qui change les chiffres, ainsi qu’après vos corrections (au passage suivant).' },
];

// How an activity's point prod gets published. Admins, owners and IT; the change is journaled.
export function PublishingDialog({ activity, onClose, onSaved }: { activity: ManagedActivity; onClose: () => void; onSaved: () => void }) {
  const { toast } = useSession();
  const [mode, setMode] = useState<PublishMode>(activity.publishing.mode);
  const [times, setTimes] = useState<string[]>(activity.publishing.times);
  const [hour, setHour] = useState('');
  const [minute, setMinute] = useState('00');
  const [saving, setSaving] = useState(false);

  // A time picked but not yet added still counts when saving.
  const picked = hour ? `${hour}:${minute}` : null;
  const withPicked = (list: string[]) => (picked ? [...new Set([...list, picked])].sort() : list);
  const add = () => {
    if (!picked) return;
    setTimes(withPicked);
    setHour('');
    setMinute('00');
  };

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await api(`/manage/activities/${activity.id}/publishing`, { method: 'PUT', json: { mode, times: mode === 'SCHEDULED' ? withPicked(times) : times } });
      toast('Publication enregistrée');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'bad');
      setSaving(false);
    }
  }

  const missingTimes = mode === 'SCHEDULED' && times.length === 0 && !picked;

  return (
    <Dialog
      title={`Publication du point prod ${activity.name}`}
      description="Chaque publication rend le point prod du jour visible à tous et envoie l’email « point prod » aux destinataires de la page Notifications."
      onClose={onClose}
      onSubmit={save}
      locked={saving}
      actions={<>
        <button type="button" className="btn btn-quiet" onClick={onClose} disabled={saving}>Annuler</button>
        <button className="btn btn-primary" disabled={saving || missingTimes} aria-busy={saving || undefined}>
          {saving ? <Loader size={16} /> : <Icon name="check" size={16} />}Enregistrer
        </button>
      </>}
    >
      <fieldset className="plain">
        <legend className="sr-only">Mode de publication</legend>
        {MODES.map((m) => (
          <label key={m.mode} className={styles.mode} data-selected={mode === m.mode || undefined}>
            <input type="radio" name="publish-mode" value={m.mode} checked={mode === m.mode} onChange={() => setMode(m.mode)} />
            <span>
              <strong>{m.title}</strong>
              <small>{m.text}</small>
            </span>
          </label>
        ))}
      </fieldset>

      {mode !== 'MANUAL' && (
        <div className="field">
          <span>Jours de production</span>
          <ul className={styles.week} aria-label="Du lundi au samedi">
            {WEEK.map(([day, on]) => <li key={day} data-off={!on || undefined}>{day}</li>)}
          </ul>
        </div>
      )}

      {mode === 'SCHEDULED' && (
        <div className="field">
          <span>Heures de publication, chaque jour de production (heure de Tunis)</span>
          {times.length > 0 ? (
            <ul className={styles.times}>
              {times.map((t) => (
                <li key={t}>
                  {t}
                  <button type="button" className={styles.timeRemove} aria-label={`Retirer ${t}`} title={`Retirer ${t}`} onClick={() => setTimes((list) => list.filter((x) => x !== t))}>
                    <Icon name="close" size={13} />
                  </button>
                </li>
              ))}
            </ul>
          ) : !picked && (
            <small className={styles.timesEmpty}>Choisissez au moins une heure.</small>
          )}
          <div className={styles.timeAdd}>
            <select className="select" aria-label="Heure" value={hour} onChange={(e) => setHour(e.target.value)}>
              <option value="">Heure</option>
              {HOURS.map((h) => <option key={h} value={h}>{h} h</option>)}
            </select>
            <span aria-hidden>:</span>
            <select className="select" aria-label="Minutes" value={minute} onChange={(e) => setMinute(e.target.value)} disabled={!hour}>
              {MINUTES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <button type="button" className="btn" onClick={add} disabled={!picked || times.length >= MAX_TIMES}>
              <Icon name="plus" size={16} />Ajouter
            </button>
          </div>
          <small>Choisissez des heures juste après un passage du robot, pour publier ses derniers chiffres.</small>
        </div>
      )}

      <p className="note">Le bouton Publier reste disponible dans tous les cas.</p>
    </Dialog>
  );
}

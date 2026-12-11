'use client';

import { useState } from 'react';
import { Icon, Loader, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/format';
import { useSession } from '@/lib/session';

const MIN_LENGTH = 8;

const MESSAGES: Record<string, string> = {
  'Current password is incorrect': 'Le mot de passe actuel est incorrect.',
  'Choose a password different from the current one': 'Choisissez un mot de passe différent de l’actuel.',
};

export default function AccountPage() {
  const { me, toast } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mismatch = confirm.length > 0 && next !== confirm;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (next.length < MIN_LENGTH) return setError(`Le nouveau mot de passe doit contenir au moins ${MIN_LENGTH} caractères.`);
    if (next !== confirm) return setError('Les deux mots de passe ne correspondent pas.');
    setBusy(true);
    setError(null);
    try {
      await api('/auth/password', { method: 'POST', json: { currentPassword: current, newPassword: next } });
      toast('Mot de passe enregistré');
      if (me?.mustChangePassword) window.location.href = '/';
      setCurrent('');
      setNext('');
      setConfirm('');
    } catch (err) {
      const message = (err as Error).message;
      setError(MESSAGES[message] ?? message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Mon compte"
        eyebrow={me ? `${me.matricule} · ${ROLE_LABEL[me.role]}` : undefined}
        description={me ? (me.mustChangePassword ? `${me.name}, choisissez votre mot de passe pour accéder au point prod.` : `${me.name}, changez ici votre mot de passe de connexion.`) : undefined}
      />

      <section className="panel narrow" aria-labelledby="password-title">
        <div className="panel-head">
          <h2 id="password-title">{me?.mustChangePassword ? 'Choisir mon mot de passe' : 'Changer mon mot de passe'}</h2>
        </div>
        <form onSubmit={submit} className="panel-body form-grid" aria-busy={busy || undefined}>
          <fieldset className="plain" disabled={busy}>
          <label className="field">
            <span>{me?.mustChangePassword ? 'Mot de passe temporaire' : 'Mot de passe actuel'}</span>
            <input className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </label>
          <label className="field">
            <span>Nouveau mot de passe (au moins {MIN_LENGTH} caractères)</span>
            <input className="input" type="password" autoComplete="new-password" minLength={MIN_LENGTH} value={next} onChange={(e) => setNext(e.target.value)} required />
          </label>
          <label className="field">
            <span>Confirmer le nouveau mot de passe</span>
            <input className="input" type="password" autoComplete="new-password" aria-invalid={mismatch || undefined} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </label>
          </fieldset>
          {(error || mismatch) && (
            <p className="error-line" role="alert">
              {error ?? 'Les deux mots de passe ne correspondent pas.'}
            </p>
          )}
          <div className="cluster">
            <button className="btn btn-primary" disabled={busy || mismatch} aria-busy={busy || undefined}>
              {busy ? <Loader size={16} /> : <Icon name="check" size={16} />}
              {busy ? 'Enregistrement…' : 'Enregistrer le mot de passe'}
            </button>
          </div>
        </form>
      </section>
    </>
  );
}

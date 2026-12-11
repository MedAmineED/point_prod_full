'use client';

import { useEffect, useState } from 'react';
import { ThemeToggle } from '@/components/ThemeToggle';
import { api } from '@/lib/api';

// The indicators every activity is built around; each keeps its own color across the app.
const LEGEND = [
  { label: 'Leads', tone: 'teal' },
  { label: 'Ventes', tone: 'gold' },
  { label: 'Clients', tone: 'indigo' },
  { label: 'Taux de transformation', tone: 'green' },
];

const MESSAGES: Record<string, string> = {
  'Invalid matricule or password': 'Matricule ou mot de passe incorrect.',
  'Too many attempts, try again in a few minutes': 'Trop de tentatives. Réessayez dans quelques minutes.',
};

// Sign-on from the LBH-BOX portal that the API refused (?sso_error=CODE, see LBH-BOX.md).
const SSO_ERROR_PARAM = 'sso_error';
const SSO_MESSAGES: Record<string, string> = {
  TICKET_EXPIRED: 'Le lien de connexion a expiré. Relancez Point Prod depuis LBH-BOX.',
  TICKET_USED: 'Ce lien de connexion a déjà été utilisé. Relancez Point Prod depuis LBH-BOX.',
  USER_INACTIVE: 'Votre compte Point Prod est désactivé.',
  USER_UNKNOWN: "Vous n'avez pas de compte Point Prod.",
};
const SSO_DEFAULT_MESSAGE = 'La connexion depuis LBH-BOX a échoué. Réessayez ou utilisez votre mot de passe.';

export default function LoginPage() {
  const [matricule, setMatricule] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get(SSO_ERROR_PARAM);
    if (code) setError(SSO_MESSAGES[code] ?? SSO_DEFAULT_MESSAGE);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user } = await api<{ user: { mustChangePassword: boolean } }>('/auth/login', { method: 'POST', json: { matricule, password } });
      window.location.href = user.mustChangePassword ? '/account' : '/';
    } catch (err) {
      const message = (err as Error).message;
      setError(MESSAGES[message] ?? message);
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="login-theme">
        <ThemeToggle />
      </div>
      <section className="login-side">
        <div className="login-brand">
          <img src="/brand/lbh-mark.png" alt="" width={72} height={72} />
          <span>
            <span>live by <strong>Hope</strong></span>
            <small>Foi, force, avenir</small>
          </span>
        </div>
        <h1 className="login-title">
          Point
          <span>Prod</span>
        </h1>
        <p>La production de chaque équipe, mise à jour par le robot toute la journée et publiée par vos admins.</p>
        <div className="login-legend" aria-label="Indicateurs suivis">
          {LEGEND.map((item) => <span key={item.label} data-tone={item.tone}>{item.label}</span>)}
        </div>
      </section>

      <form className="login-form" onSubmit={submit} data-error={Boolean(error)}>
        <h2>Connexion</h2>
        <p>Utilisez votre matricule et votre mot de passe.</p>
        <label className="field">
          <span>Matricule</span>
          <input
            className="input login-input"
            value={matricule}
            onChange={(e) => setMatricule(e.target.value.toUpperCase())}
            placeholder="EMP-10000"
            autoComplete="username"
            autoCapitalize="characters"
            spellCheck={false}
            required
            autoFocus
          />
        </label>
        <label className="field">
          <span>Mot de passe</span>
          <input
            className="input login-input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error && <p className="error-line" role="alert">{error}</p>}
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
        <p className="faint small">Mot de passe oublié ? Demandez à votre superadmin de le réinitialiser.</p>
      </form>
    </main>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { useConfirm } from '@/components/manage/useConfirm';
import { Dialog, Drawer, EmptyState, Icon, Loader, PageHeader, SkeletonRows } from '@/components/ui';
import { api } from '@/lib/api';
import { ago, ROLE_LABEL } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Employee, Role, User } from '@/lib/types';
import styles from './users.module.css';

const ROLES: { value: Role; help: string }[] = [
  { value: 'ADMIN', help: 'Voit les données en direct, gère les agents et publie.' },
  { value: 'OWNER', help: 'Mêmes droits qu’un admin ; son tableau de bord s’ouvre sur les points prod publiés.' },
  { value: 'SUPERADMIN', help: 'Tous les droits d’un admin, et gère les comptes utilisateurs.' },
  { value: 'RESPONSABLE', help: 'Voit le point prod publié des activités ouvertes sur la page Accès.' },
];

const ROLE_TAG: Record<Role, string> = { ADMIN: 'tag-info', SUPERADMIN: 'tag-warn', OWNER: 'tag-warn', RESPONSABLE: '' };

interface Draft {
  id?: number;
  matricule: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
}

const EMPTY: Draft = { matricule: '', name: '', email: '', role: 'RESPONSABLE', active: true };

export default function UsersPage() {
  const { me, toast } = useSession();
  const { confirm, dialog } = useConfirm();
  const [users, setUsers] = useState<User[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState<number | null>(null);
  const [secret, setSecret] = useState<{ name: string; matricule: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<User[]>('/users').then(setUsers).catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const { id, ...body } = draft;
    setSaving(true);
    try {
      if (id) {
        await api(`/users/${id}`, { method: 'PATCH', json: body });
        toast('Utilisateur enregistré');
      } else {
        const created = await api<{ user: User; password: string }>('/users', { method: 'POST', json: body });
        setSecret({ name: created.user.name, matricule: created.user.matricule, password: created.password });
      }
      setDraft(null);
      load();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setSaving(false);
    }
  }

  // Prefills name and email from the staff directory when the matricule is known.
  async function lookup(matricule: string) {
    if (!draft || draft.id || !matricule.trim()) return;
    try {
      const employee = await api<Employee>(`/employees/${encodeURIComponent(matricule.trim())}`);
      setDraft((d) => d && { ...d, name: d.name || employee.workName || employee.fullName, email: d.email || employee.email || '' });
    } catch {}
  }

  async function resetPassword(user: User) {
    const ok = await confirm({
      title: `Nouveau mot de passe pour ${user.name} ?`,
      body: 'Un mot de passe temporaire sera généré et affiché une seule fois. Son mot de passe actuel ne fonctionnera plus.',
      action: 'Générer le mot de passe',
    });
    if (!ok) return;
    setResetting(user.id);
    try {
      const { password } = await api<{ password: string }>(`/users/${user.id}/reset-password`, { method: 'POST' });
      setSecret({ name: user.name, matricule: user.matricule, password });
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setResetting(null);
    }
  }

  const closeDraft = () => {
    if (!saving) setDraft(null);
  };

  return (
    <>
      <PageHeader
        title="Utilisateurs"
        description="Qui peut se connecter et avec quel rôle. Les activités et équipes des responsables se règlent sur la page Accès."
        actions={
          <button className="btn btn-primary" onClick={() => setDraft({ ...EMPTY })}>
            <Icon name="plus" size={16} />
            Ajouter un utilisateur
          </button>
        }
      />

      {error && (
        <EmptyState framed tone="error" icon="warning" title="Les utilisateurs n’ont pas pu être chargés" action={<button type="button" className="btn" onClick={load}>Réessayer</button>}>
          {error}
        </EmptyState>
      )}

      {!error && (
        <section className="panel" aria-busy={!users || undefined}>
          {!users ? (
            <SkeletonRows rows={5} columns={4} />
          ) : users.length === 0 ? (
            <EmptyState icon="users" title="Aucun utilisateur" action={<button type="button" className="btn btn-primary" onClick={() => setDraft({ ...EMPTY })}>Ajouter un utilisateur</button>}>
              Ajoutez la première personne qui pourra se connecter.
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table className={`pp-table table-left users-table ${styles.table}`}>
                <thead>
                  <tr>
                    <th>Nom et matricule</th>
                    <th>Rôle</th>
                    <th>Équipes</th>
                    <th>Dernière connexion</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id} className={user.active ? '' : 'is-zero'} aria-busy={resetting === user.id || undefined}>
                      <td>
                        <span className="cell-title">{user.name}</span>
                        <span className="cell-sub">
                          {user.matricule} · {user.email}
                        </span>
                      </td>
                      <td>
                        <span className={styles.tags}>
                          <span className={`tag ${ROLE_TAG[user.role]}`}>{ROLE_LABEL[user.role]}</span>
                          {!user.active && <span className="tag tag-bad">Désactivé</span>}
                          {user.active && user.mustChangePassword && <span className="tag">Mot de passe temporaire</span>}
                        </span>
                      </td>
                      <td className="muted">{user.teams.map((t) => t.team.name).join(', ') || '—'}</td>
                      <td className="muted">{ago(user.lastLoginAt)}</td>
                      <td className="td-actions">
                        <span className={styles.actions}>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Modifier"
                            aria-label={`Modifier ${user.name}`}
                            onClick={() => setDraft({ id: user.id, matricule: user.matricule, name: user.name, email: user.email, role: user.role, active: user.active })}
                          >
                            <Icon name="edit" size={17} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Nouveau mot de passe"
                            aria-label={`Nouveau mot de passe pour ${user.name}`}
                            disabled={resetting !== null}
                            aria-busy={resetting === user.id || undefined}
                            onClick={() => resetPassword(user)}
                          >
                            {resetting === user.id ? <Loader size={16} /> : <Icon name="restore" size={17} />}
                          </button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {draft && (
        <Drawer
          title={draft.id ? `Modifier ${draft.name}` : 'Nouvel utilisateur'}
          description={draft.id ? 'Les changements de rôle s’appliquent à la prochaine page ouverte.' : 'Un mot de passe temporaire sera affiché une seule fois ; la personne le remplace à sa première connexion.'}
          onClose={closeDraft}
          onSubmit={save}
          footer={
            <>
              <button type="button" className="btn btn-quiet" onClick={closeDraft} disabled={saving}>
                Annuler
              </button>
              <button className="btn btn-primary" disabled={saving} aria-busy={saving || undefined}>
                {saving ? <Loader size={16} /> : <Icon name={draft.id ? 'check' : 'plus'} size={16} />}
                {saving ? (draft.id ? 'Enregistrement…' : 'Création…') : draft.id ? 'Enregistrer' : 'Créer le compte'}
              </button>
            </>
          }
        >
          <fieldset className="plain form-grid" disabled={saving}>
            <label className="field">
              <span>Matricule (identifiant de connexion)</span>
              <input
                className="input"
                required
                autoFocus
                value={draft.matricule}
                placeholder="EMP-10000"
                onChange={(e) => setDraft({ ...draft, matricule: e.target.value.toUpperCase() })}
                onBlur={(e) => lookup(e.target.value)}
              />
            </label>
            <div className="form-grid-2">
              <label className="field">
                <span>Nom et prénom</span>
                <input className="input" required minLength={2} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
              <label className="field">
                <span>Email</span>
                <input className="input" type="email" required value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
              </label>
            </div>
            <div className="field">
              <span id="user-role-label">Rôle</span>
              <div className={styles.roles} role="radiogroup" aria-labelledby="user-role-label">
                {ROLES.map((r) => (
                  <label key={r.value}>
                    <input
                      type="radio"
                      name="role"
                      checked={draft.role === r.value}
                      disabled={draft.id === me?.id && r.value !== 'SUPERADMIN'}
                      onChange={() => setDraft({ ...draft, role: r.value })}
                    />
                    <span>
                      <strong>{ROLE_LABEL[r.value]}</strong>
                      <span>{r.help}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            {draft.id && draft.id !== me?.id && (
              <button type="button" role="switch" aria-checked={draft.active} className="toggle" onClick={() => setDraft({ ...draft, active: !draft.active })}>
                <span className="switch" aria-hidden />
                {draft.active ? 'Compte actif' : 'Compte bloqué : la connexion est refusée'}
              </button>
            )}
          </fieldset>
        </Drawer>
      )}

      {secret && (
        <Dialog
          title={`Mot de passe temporaire de ${secret.name}`}
          description={
            <>
              Matricule <strong>{secret.matricule}</strong>
            </>
          }
          onClose={() => setSecret(null)}
          actions={
            <>
              <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(secret.password).then(() => toast('Mot de passe copié'))}>
                <Icon name="copy" size={16} />
                Copier
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setSecret(null)}>
                C&apos;est noté
              </button>
            </>
          }
        >
          <div className="code-reveal">{secret.password}</div>
          <p className="note">Transmettez-le directement à la personne : elle devra choisir son propre mot de passe à la première connexion. Il ne sera plus affiché.</p>
        </Dialog>
      )}
      {dialog}
    </>
  );
}

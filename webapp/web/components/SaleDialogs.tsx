'use client';

import { useEffect, useState } from 'react';
import { Dialog, Icon, Loader } from '@/components/ui';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Sale, SaleComment, SalesPage } from '@/lib/types';

interface Base {
  slug: string;
  sale: Sale;
  onClose: () => void;
  /** After a change: reload the list so the counts and states follow. */
  onDone: () => void;
}

const who = (sale: Sale) => sale.agent?.fullName ?? sale.agentName;

// Taking a wrongly entered sale out of the figures: it stays listed, can be put back, and the reason is journaled.
export function RemoveSaleDialog({ slug, sale, onClose, onDone }: Base) {
  const { toast } = useSession();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await api(`/activities/${slug}/sales/${sale.id}/remove`, { method: 'POST', json: { reason } });
      toast('Vente retirée des chiffres');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'bad');
      setSaving(false);
    }
  }

  return (
    <Dialog
      title="Retirer la vente"
      description={`« ${sale.opportunityName} » de ${who(sale)} ne comptera plus dans le point prod. Elle reste dans la liste et peut être rétablie.`}
      onClose={onClose}
      onSubmit={submit}
      locked={saving}
      actions={<>
        <button type="button" className="btn" disabled={saving} onClick={onClose}>Annuler</button>
        <button type="submit" className="btn btn-danger btn-primary" disabled={saving || !reason.trim()} aria-busy={saving || undefined}>
          {saving ? <Loader size={16} /> : <Icon name="trash" size={16} />}
          Retirer
        </button>
      </>}
    >
      <label className="field">
        <span>Raison</span>
        <textarea className="input" rows={3} maxLength={500} required autoFocus placeholder="Ex. : doublon de la vente PPN-…, saisie sur le mauvais client" value={reason} onChange={(e) => setReason(e.target.value)} />
        <small>Inscrite au journal avec votre nom.</small>
      </label>
    </Dialog>
  );
}

// Giving a sale to the agent who really made it.
export function ReassignSaleDialog({ slug, sale, agents, onClose, onDone }: Base & { agents: NonNullable<SalesPage['agents']> }) {
  const { toast } = useSession();
  const [agentId, setAgentId] = useState('');
  const [saving, setSaving] = useState(false);
  const teams = [...new Set(agents.map((a) => a.team.name))];

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await api(`/activities/${slug}/sales/${sale.id}/reassign`, { method: 'POST', json: { agentId: Number(agentId) } });
      toast('Vente attribuée');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'bad');
      setSaving(false);
    }
  }

  return (
    <Dialog
      title="Changer l’agent de la vente"
      description={`« ${sale.opportunityName} » compte aujourd’hui pour ${who(sale)}.`}
      onClose={onClose}
      onSubmit={submit}
      locked={saving}
      actions={<>
        <button type="button" className="btn" disabled={saving} onClick={onClose}>Annuler</button>
        <button type="submit" className="btn btn-primary" disabled={saving || !agentId} aria-busy={saving || undefined}>
          {saving ? <Loader size={16} /> : <Icon name="check" size={16} />}
          Attribuer
        </button>
      </>}
    >
      <label className="field">
        <span>Agent</span>
        <select className="input" required autoFocus value={agentId} onChange={(e) => setAgentId(e.target.value)}>
          <option value="">Choisir un agent…</option>
          {teams.map((team) => (
            <optgroup key={team} label={team}>
              {agents.filter((a) => a.team.name === team && a.id !== sale.agent?.id).map((a) => <option key={a.id} value={a.id}>{a.fullName}</option>)}
            </optgroup>
          ))}
        </select>
        <small>Le changement est inscrit au journal avec l’agent d’avant.</small>
      </label>
    </Dialog>
  );
}

// A sale's comment thread; admins add to it, owners read it.
export function SaleCommentsDialog({ slug, sale, canWrite, onClose, onDone }: Base & { canWrite: boolean }) {
  const { toast } = useSession();
  const [comments, setComments] = useState<SaleComment[] | null>(null);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    api<SaleComment[]>(`/activities/${slug}/sales/${sale.id}/comments`).then(setComments).catch((e: Error) => { toast(e.message, 'bad'); setComments([]); });
  }, [slug, sale.id, toast]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const comment = await api<SaleComment>(`/activities/${slug}/sales/${sale.id}/comments`, { method: 'POST', json: { text } });
      setComments((list) => [...(list ?? []), comment]);
      setText('');
      setAdded(true);
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setSaving(false);
    }
  }

  const close = () => (added ? onDone() : onClose());

  return (
    <Dialog
      size="l"
      title="Commentaires"
      description={`« ${sale.opportunityName} », ${who(sale)}.`}
      onClose={close}
      onSubmit={canWrite ? submit : undefined}
      locked={saving}
      actions={<>
        <button type="button" className="btn" disabled={saving} onClick={close}>Fermer</button>
        {canWrite && (
          <button type="submit" className="btn btn-primary" disabled={saving || !text.trim()} aria-busy={saving || undefined}>
            {saving ? <Loader size={16} /> : <Icon name="plus" size={16} />}
            Ajouter
          </button>
        )}
      </>}
    >
      {comments === null ? (
        <Loader label="Chargement des commentaires…" />
      ) : comments.length ? (
        <ol className="comment-thread">
          {comments.map((c) => (
            <li key={c.id}>
              <div><strong>{c.user.name}</strong><span>{dateTime(c.createdAt)}</span></div>
              <p>{c.text}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="note">Aucun commentaire sur cette vente.</p>
      )}
      {canWrite && (
        <label className="field">
          <span>Nouveau commentaire</span>
          <textarea className="input" rows={3} maxLength={2000} autoFocus value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      )}
    </Dialog>
  );
}

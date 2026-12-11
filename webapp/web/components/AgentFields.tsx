'use client';

export interface AgentDraft {
  fullName: string;
  matricule: string;
  email: string;
  salesforceName: string;
  agentEloquant: string;
}

export const emptyAgentDraft = (): AgentDraft => ({ fullName: '', matricule: '', email: '', salesforceName: '', agentEloquant: '' });

export function AgentFields({ value, onChange, canSetEloquant }: { value: AgentDraft; onChange: (draft: AgentDraft) => void; canSetEloquant: boolean }) {
  const change = (field: keyof AgentDraft, text: string) => onChange({ ...value, [field]: text });
  return (
    <>
      <div className="row-2">
        <label className="field">
          <span>Nom complet de l&apos;agent</span>
          <input className="input" value={value.fullName} onChange={e => change('fullName', e.target.value)} required minLength={2} autoComplete="off" />
        </label>
        <label className="field">
          <span>Matricule (fichier du personnel)</span>
          <input className="input" value={value.matricule} onChange={e => change('matricule', e.target.value.toUpperCase())} placeholder="EMP-10000" autoComplete="off" />
        </label>
      </div>
      <div className="row-2">
        <label className="field">
          <span>Email Diabolocom (leads)</span>
          <input className="input" type="email" value={value.email} onChange={e => change('email', e.target.value)} autoComplete="off" />
        </label>
        <label className="field">
          <span>Nom Salesforce (ventes)</span>
          <input className="input" value={value.salesforceName} onChange={e => change('salesforceName', e.target.value)} autoComplete="off" />
        </label>
      </div>
      {canSetEloquant && (
        <label className="field">
          <span>Identifiant agent Eloquant (Débordement)</span>
          <input className="input" value={value.agentEloquant} onChange={e => change('agentEloquant', e.target.value)} maxLength={191} placeholder="prenom_nom" autoComplete="off" />
          <small className="faint">Saisissez l&apos;identifiant de la source Débordement. Laissez vide si la correspondance n&apos;est pas encore connue.</small>
        </label>
      )}
    </>
  );
}

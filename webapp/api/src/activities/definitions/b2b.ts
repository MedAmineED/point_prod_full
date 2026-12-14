import { ActivityDefinition, ColumnDef } from './activity-definition';

// Business rules of the B2B point prod (NCC - Tunis, team "Sales - Mkt - KAM  - Strat" in Salesforce).
// Unlike the other activities, nothing comes from the generic Lead/Sale computation: the "b2b" extension
// reads the leads of two Diabolocom queues and classifies each sale with the agents' call log
// (see b2b/b2b-matching.ts). This definition only declares the columns, in the order asked.
// The « Nbr clients » columns are the numerators of the TRs (countAgent in b2b-matching.ts); they are table
// columns only, so the cards, the team comparison and the email summary keep showing the leads and the TRs.
// No colour thresholds were given for the B2B TRs: values are shown without a level.

const columns: ColumnDef[] = [
  { key: 'name', label: 'Nom & Prénom', format: 'text' },
  { key: 'leadTotal', label: 'Lead total', shortLabel: 'Lead', format: 'int', tone: 'teal', group: 'Leads', hint: 'Lead transfert + lead entrant', emailSummary: true },
  { key: 'leadTransfert', label: 'Lead transfert', shortLabel: 'L. transf.', format: 'int', tone: 'indigo', group: 'Leads', hint: 'Appels traités sur la file FR_B2B_InternalTransfer (Diabolocom)', emailSummary: true },
  { key: 'leadEntrant', label: 'Lead entrant', shortLabel: 'L. entrant', format: 'int', tone: 'gold', group: 'Leads', hint: 'Appels traités sur la file FR_B2B_ppc_Inbound (Diabolocom)', emailSummary: true },
  { key: 'clientTotal', label: 'Nbr clients total', shortLabel: 'Clients', format: 'int', tone: 'teal', group: 'Clients', tableOnly: true, hint: 'Clients distincts ayant une vente ce jour (même compte Salesforce, sinon même téléphone, = un client), ventes non saisies comprises : numérateur du TR global' },
  { key: 'clientTransfert', label: 'Nbr clients transfert', shortLabel: 'Cl. transf.', format: 'int', tone: 'indigo', group: 'Clients', tableOnly: true, hint: 'Clients des ventes retrouvées dans le fichier des appels avec « Transfert IN = Oui » : numérateur du TR transfert' },
  { key: 'clientEntrant', label: 'Nbr clients entrant', shortLabel: 'Cl. entrant', format: 'int', tone: 'gold', group: 'Clients', tableOnly: true, hint: 'Clients des autres ventes retrouvées dans le fichier des appels (entrant) : numérateur du TR entrant' },
  { key: 'trTransfert', label: 'TR transfert', shortLabel: 'TR transf.', format: 'percent', decimals: 2, tone: 'indigo', group: 'Taux de transformation', hint: 'Clients des ventes « Transfert IN = Oui » / lead transfert', emailSummary: true },
  { key: 'trEntrant', label: 'TR entrant', shortLabel: 'TR entrant', format: 'percent', decimals: 2, tone: 'gold', group: 'Taux de transformation', hint: 'Clients des autres ventes saisies / lead entrant', emailSummary: true },
  { key: 'trGlobal', label: 'TR global', shortLabel: 'TR global', format: 'percent', decimals: 2, tone: 'green', group: 'Taux de transformation', hint: 'Tous les clients, ventes non saisies comprises / lead total', primary: true, emailSummary: true },
];

const empty = () => ({});

export const b2b: ActivityDefinition = {
  slug: 'b2b',
  label: 'B2B : lead transfert / entrant (files Diabolocom), TR par client avec le fichier des appels',
  extensions: ['b2b'],
  columns,
  kpis: [],
  classifySale: () => ({ isCyber: false }),
  describeSale: (sale) => sale.recordType ?? '—',
  // Every value comes from the b2b extension, merged over these empty rows.
  computeRow: empty,
  computeDerived: empty,
  computeTotals: empty,
};

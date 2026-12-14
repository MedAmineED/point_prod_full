// B2B rules, without any database or sheet access so they can be tested on their own.
//
// - Leads come from two Diabolocom queues: FR_B2B_InternalTransfer (lead transfert) and FR_B2B_ppc_Inbound (lead entrant).
// - A Salesforce sale is looked up in the agents' call log (sheet "Historique Appels – Référence"): by opportunity id,
//   then by account id, then by phone. "Transfert IN" = Oui on the matched call makes it a transfer sale, otherwise
//   it is an inbound (entrant) sale. A sale found nowhere is "non saisie": it counts in TR global only.
// - TRs count clients, not sales: sales of the same account (or, without one, the same phone) are one client.

export const TRANSFER_QUEUE = 'FR_B2B_InternalTransfer';
export const INBOUND_QUEUE = 'FR_B2B_ppc_Inbound';

export type B2bChannel = 'transfer' | 'inbound' | 'unmatched';
export type MatchedBy = 'opportunity' | 'account' | 'phone';

/** Salesforce ids are 15 characters, or 18 with a checksum suffix: compare their first 15. */
export const sfId = (id?: string | null): string | null => {
  const value = (id ?? '').trim();
  return /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/.test(value) ? value.slice(0, 15) : null;
};

/** The last 9 digits, so "0033 6 12…", "06 12…" and "612…" are the same number. */
export const phoneKey = (phone?: string | null): string | null => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : null;
};

/** Opportunity and account ids found in a Salesforce link ("…/Opportunity/006…/view?ws=…/Account/001…"). */
export function idsFromLink(link?: string | null): { opportunityId: string | null; accountId: string | null } {
  let text = String(link ?? '');
  try { text = decodeURIComponent(text); } catch { /* keep it as written */ }
  const first = (re: RegExp) => sfId(re.exec(text)?.[1]);
  return {
    opportunityId: first(/\/(006[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?)(?![a-zA-Z0-9])/),
    accountId: first(/\/(001[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?)(?![a-zA-Z0-9])/),
  };
}

export interface CallRef {
  id?: number;
  sourceId: string;
  /** YYYY-MM-DD, or null when the sheet has no readable date. */
  date: string | null;
  opportunityId: string | null;
  accountId: string | null;
  phone: string | null;
  transferIn: boolean | null;
}

export interface SaleRef {
  externalId: string;
  accountId?: string | null;
  phone?: string | null;
  /** YYYY-MM-DD */
  date: string;
}

export interface SaleMatch {
  channel: B2bChannel;
  call: CallRef | null;
  by: MatchedBy | null;
}

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** Looks sales up in the call log; build it once per computation. */
export class CallIndex {
  private readonly byKey = new Map<string, CallRef[]>();

  constructor(calls: CallRef[]) {
    for (const call of calls) {
      for (const key of [call.opportunityId && `o:${call.opportunityId}`, call.accountId && `a:${call.accountId}`, call.phone && `p:${call.phone}`]) {
        if (!key) continue;
        const list = this.byKey.get(key) ?? [];
        list.push(call);
        this.byKey.set(key, list);
      }
    }
  }

  /** Opportunity first, then account, then phone; among several calls, the one closest to the sale's day. */
  match(sale: SaleRef): SaleMatch {
    const keys: [MatchedBy, string | null][] = [
      ['opportunity', sfId(sale.externalId) && `o:${sfId(sale.externalId)}`],
      ['account', sfId(sale.accountId) && `a:${sfId(sale.accountId)}`],
      ['phone', phoneKey(sale.phone) && `p:${phoneKey(sale.phone)}`],
    ];
    for (const [by, key] of keys) {
      const calls = key ? this.byKey.get(key) : undefined;
      if (!calls?.length) continue;
      const call = closest(calls, sale.date);
      return { channel: call.transferIn ? 'transfer' : 'inbound', call, by };
    }
    return { channel: 'unmatched', call: null, by: null };
  }
}

function closest(calls: CallRef[], day: string): CallRef {
  const target = dayNumber(day);
  const distance = (call: CallRef) => (call.date ? Math.abs(dayNumber(call.date) - target) : Number.MAX_SAFE_INTEGER);
  // Same distance: the later call wins (the sheet is in order, so the last one written).
  return calls.reduce((best, call) => (distance(call) <= distance(best) ? call : best));
}

/** The client a sale belongs to: its account, else its phone, else the sale alone. */
export const clientKey = (sale: SaleRef) => sfId(sale.accountId) ?? (phoneKey(sale.phone) ? `p:${phoneKey(sale.phone)}` : `sale:${sale.externalId}`);

export interface B2bCounts {
  leadTransfert: number;
  leadEntrant: number;
  clientTransfert: number;
  clientEntrant: number;
  clientTotal: number;
  /** Sales found nowhere in the call log. */
  nonSaisies: number;
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

/** One agent's (or one team's) counts from its queue leads and classified sales. */
export function countAgent(leads: { queue: string; leads: number }[], sales: (SaleRef & { channel: B2bChannel })[]): B2bCounts {
  const clients = (channel?: B2bChannel) => new Set(sales.filter((s) => !channel || s.channel === channel).map(clientKey)).size;
  const queueLeads = (queue: string) => leads.filter((l) => l.queue === queue).reduce((n, l) => n + l.leads, 0);
  return {
    leadTransfert: queueLeads(TRANSFER_QUEUE),
    leadEntrant: queueLeads(INBOUND_QUEUE),
    clientTransfert: clients('transfer'),
    clientEntrant: clients('inbound'),
    clientTotal: clients(),
    nonSaisies: sales.filter((s) => s.channel === 'unmatched').length,
  };
}

/** The values of a row of the point prod: leads, and each TR on clients (never a mean of the agents' rates). */
export function b2bRowValues(c: B2bCounts) {
  const leadTotal = c.leadTransfert + c.leadEntrant;
  return {
    leadTotal,
    leadTransfert: c.leadTransfert,
    leadEntrant: c.leadEntrant,
    trTransfert: ratio(c.clientTransfert, c.leadTransfert),
    trEntrant: ratio(c.clientEntrant, c.leadEntrant),
    trGlobal: ratio(c.clientTotal, leadTotal),
    // The « Nbr clients » columns, numerators of the TRs; nonSaisies stays private to the API.
    clientTransfert: c.clientTransfert,
    clientEntrant: c.clientEntrant,
    clientTotal: c.clientTotal,
    nonSaisies: c.nonSaisies,
  };
}

/** Sums counts of several rows (a team, the whole activity). */
export function sumCounts(rows: Partial<Record<keyof B2bCounts, unknown>>[]): B2bCounts {
  const total = (key: keyof B2bCounts) => rows.reduce<number>((n, row) => n + (Number(row[key]) || 0), 0);
  return {
    leadTransfert: total('leadTransfert'), leadEntrant: total('leadEntrant'),
    clientTransfert: total('clientTransfert'), clientEntrant: total('clientEntrant'), clientTotal: total('clientTotal'),
    nonSaisies: total('nonSaisies'),
  };
}

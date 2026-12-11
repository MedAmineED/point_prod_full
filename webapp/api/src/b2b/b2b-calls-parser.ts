import { CallRef, idsFromLink, phoneKey } from './b2b-matching';

// The agents' call log (Google Sheet "Historique Appels – Référence", tab "Appels"), read with formatted values.
// Columns are found by their header, so moving a column in the sheet does not break the import.

export interface B2bCallRecord extends CallRef {
  expert: string | null;
  link: string | null;
}

const HEADERS = {
  id: 'id',
  date: 'date',
  expert: 'expert',
  link: 'lien salesforce du compte',
  transferIn: 'transfert in',
  phone: 'numéro 1 avec 0033xx',
} as const;

const normalize = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** "01/12/2026" (or ISO) → "2026-12-01"; anything else → null. */
function day(value: unknown): string | null {
  const text = String(value ?? '').trim();
  const fr = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  const iso = fr ? `${fr[3]}-${fr[2].padStart(2, '0')}-${fr[1].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}/.exec(text)?.[0];
  if (!iso) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

function yesNo(value: unknown): boolean | null {
  const text = normalize(value);
  if (text === 'oui') return true;
  if (text === 'non') return false;
  return null;
}

/** The whole tab is validated before anything is stored: a malformed read never replaces the previous snapshot. */
export function parseB2bCalls(values: unknown[][]): B2bCallRecord[] {
  if (!Array.isArray(values) || !Array.isArray(values[0])) throw new Error('Appels B2B : feuille vide');
  const headers = values[0].map(normalize);
  const column = Object.fromEntries(Object.entries(HEADERS).map(([key, label]) => {
    const index = headers.indexOf(label);
    if (index < 0 || headers.lastIndexOf(label) !== index) throw new Error(`Appels B2B : colonne « ${label} » absente ou en double`);
    return [key, index];
  })) as Record<keyof typeof HEADERS, number>;

  const records: B2bCallRecord[] = [];
  for (const [index, row] of values.entries()) {
    if (index === 0 || !Array.isArray(row)) continue;
    const cell = (key: keyof typeof HEADERS) => row[column[key]];
    const link = String(cell('link') ?? '').trim() || null;
    const phoneCell = String(cell('phone') ?? '').trim();
    // The number column sometimes holds a pasted Salesforce link instead of a number.
    const fromPhoneCell = /lightning/.test(phoneCell) ? idsFromLink(phoneCell) : { opportunityId: null, accountId: null };
    const ids = idsFromLink(link);
    const record: B2bCallRecord = {
      sourceId: String(cell('id') ?? '').trim() || `ligne-${index + 1}`,
      date: day(cell('date')),
      expert: String(cell('expert') ?? '').trim() || null,
      link,
      opportunityId: ids.opportunityId ?? fromPhoneCell.opportunityId,
      accountId: ids.accountId ?? fromPhoneCell.accountId,
      phone: /lightning/.test(phoneCell) ? null : phoneKey(phoneCell),
      transferIn: yesNo(cell('transferIn')),
    };
    // Blank lines at the bottom of the sheet.
    if (!record.expert && !record.link && !record.phone && !record.date) continue;
    records.push(record);
  }
  if (!records.length) throw new Error('Appels B2B : aucune ligne de données');
  return records;
}

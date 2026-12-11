export interface DebordementRecord {
  date: string;
  firstDayOfWeek: string | null;
  firstQueue: string;
  agentTeam: string;
  assignmentSite: string;
  pp: number | null;
  answered: number;
  clientRaw: number | null;
  completed: number | null;
  agentEloquant: string;
}

const REQUIRED = ['date_actual', 'first_queue', 'agent_team', 'assignment_site', 'answered', 'client_raw', 'agent_eloquant'];

function dateValue(value: unknown, fail: (message: string) => never): string {
  if (typeof value === 'number' || /^\d{1,5}(?:\.\d+)?$/.test(String(value))) {
    const serial = Number(value);
    if (!Number.isFinite(serial) || serial < 1 || serial > 109574) return fail('date Google Sheets invalide');
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10);
  }
  const text = String(value ?? '').trim();
  const french = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  const iso = french ? `${french[3]}-${french[2]}-${french[1]}` : text;
  const date = new Date(`${iso}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return fail('date invalide');
  return iso;
}

/** Validate the entire read before storage; malformed snapshots must never clear old data. */
export function parseDebordement(values: unknown[][]): DebordementRecord[] {
  if (!Array.isArray(values) || !Array.isArray(values[0])) throw new Error('Débordement : feuille vide');
  const headers = values[0].map(value => String(value).trim().toLowerCase());
  for (const key of REQUIRED) {
    if (headers.filter(header => header === key).length !== 1) throw new Error(`Débordement : colonne requise ${key} absente ou dupliquée`);
  }
  const seen = new Set<string>();
  const records: DebordementRecord[] = [];
  for (const [index, row] of values.entries()) {
    if (index === 0 || !row.some(value => value !== '' && value != null)) continue;
    const fail = (message: string): never => { throw new Error(`Débordement : ligne ${index + 1}, ${message}`); };
    const cell = (key: string) => row[headers.indexOf(key)];
    const text = (key: string): string => {
      const value = String(cell(key) ?? '').trim();
      if (!value || value.length > 191) return fail(`${key} vide ou trop long`);
      return value;
    };
    const count = (key: string, optional = false): number | null => {
      const raw = cell(key);
      if (raw === '' || raw == null || (typeof raw === 'string' && !raw.trim())) return optional ? null : fail(`${key} manquant`);
      if (typeof raw !== 'number' && typeof raw !== 'string') return fail(`${key} invalide`);
      const value = Number(typeof raw === 'string' ? raw.trim().replace(/[\s\u00a0]/g, '') : raw);
      if (!Number.isSafeInteger(value) || value < 0 || value > 2147483647) return fail(`${key} doit être un entier positif ou nul`);
      return value;
    };
    const record: DebordementRecord = {
      date: dateValue(cell('date_actual'), fail),
      firstDayOfWeek: cell('first_day_of_week') === '' || cell('first_day_of_week') == null ? null : dateValue(cell('first_day_of_week'), fail),
      firstQueue: text('first_queue'), agentTeam: text('agent_team'), assignmentSite: text('assignment_site'),
      pp: count('pp', true), answered: count('answered')!, clientRaw: count('client_raw', true), completed: count('completed', true),
      agentEloquant: text('agent_eloquant').toLowerCase(),
    };
    const key = JSON.stringify([record.date, record.firstQueue, record.agentTeam, record.assignmentSite, record.agentEloquant]);
    if (seen.has(key)) fail('doublon de la clé date/file/équipe/site/agent');
    seen.add(key);
    records.push(record);
  }
  if (!records.length) throw new Error('Débordement : aucune ligne de données');
  return records;
}

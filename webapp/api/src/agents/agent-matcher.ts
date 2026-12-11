// Matches the same person across sources: Salesforce gives "Ahmed Bouallegue",
// Diabolocom gives "Bouallegue.Ahmed@livebyhope.fr". Names are compared without accents,
// case, separators or digits, in either order.

export interface MatchableAgent {
  id: number;
  fullName: string;
  email: string | null;
  salesforceName: string | null;
}

function tokens(value: string): string[] {
  const base = value.includes('@') ? value.split('@')[0] : value;
  return base
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

export function matchKeys(value: string | null | undefined): string[] {
  if (!value) return [];
  const parts = tokens(value);
  if (parts.length === 0) return [];
  return [parts.join(''), [...parts].reverse().join(''), [...parts].sort().join('')];
}

/** "bouallegue.ahmed@x.fr" -> "Bouallegue Ahmed" */
export function displayName(value: string): string {
  const base = value.includes('@') ? value.split('@')[0] : value;
  return base
    .split(/[._\s-]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join(' ');
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = current;
    }
  }
  return row[b.length];
}

// Spelling tolerance ("Chedi Tebiny" = "Chedy Tebini"): only for full names long enough
// that two letters cannot turn one person into another, and only with a single candidate.
const FUZZY_MIN_LENGTH = 10;
const FUZZY_MAX_EDITS = 2;

export class AgentMatcher<T extends MatchableAgent> {
  private readonly index = new Map<string, T>();

  constructor(agents: T[]) {
    agents.forEach((agent) => this.add(agent));
  }

  add(agent: T) {
    for (const source of [agent.fullName, agent.email, agent.salesforceName]) {
      for (const key of matchKeys(source)) if (!this.index.has(key)) this.index.set(key, agent);
    }
  }

  find(value: string): T | undefined {
    const keys = matchKeys(value);
    for (const key of keys) {
      const agent = this.index.get(key);
      if (agent) return agent;
    }
    return this.findClose(keys);
  }

  private findClose(keys: string[]): T | undefined {
    const candidates = new Set<T>();
    for (const key of keys.slice(0, 2)) {
      if (key.length < FUZZY_MIN_LENGTH) continue;
      for (const [known, agent] of this.index) {
        if (Math.abs(known.length - key.length) <= FUZZY_MAX_EDITS && distance(key, known) <= FUZZY_MAX_EDITS) candidates.add(agent);
      }
    }
    return candidates.size === 1 ? [...candidates][0] : undefined;
  }
}

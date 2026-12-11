import { AgentMatcher, MatchableAgent } from './agent-matcher';

// A roster states who works in an activity: each person's team and the identifiers every source
// uses for them (Salesforce owner name, Diabolocom login, Eloquant id, company matricule).
// Planning is pure so it can be printed and checked before anything is written.

export interface RosterTeam { slug: string; name: string }

export interface RosterAgent {
  team: string;
  fullName: string;
  salesforceName: string;
  email: string;
  agentEloquant?: string | null;
  matricule?: string | null;
}

export interface Roster { activity: string; teams: RosterTeam[]; agents: RosterAgent[] }

export interface ExistingAgent extends MatchableAgent {
  teamId: number;
  matricule: string | null;
  agentEloquant: string | null;
}

/** Fields of an agent the roster sets. */
export interface AgentFields {
  teamId: number;
  fullName: string;
  salesforceName: string;
  email: string;
  agentEloquant?: string;
  matricule?: string;
}

export type RosterStep =
  | { kind: 'create'; person: string; data: AgentFields; warnings: string[] }
  | { kind: 'update'; person: string; agentId: number; data: Partial<AgentFields>; warnings: string[] }
  | { kind: 'unchanged'; person: string; agentId: number; warnings: string[] };

export interface RosterContext {
  /** Agents of the roster's activity only; agents of other activities are never changed. */
  agents: ExistingAgent[];
  /** Team ids of the activity by slug (the roster's teams must exist when the plan is applied). */
  teamIds: Map<string, number>;
  /** Matricules of the staff directory. */
  employees: Set<string>;
  /** Owner agent id of every matricule / Eloquant id already used, in any activity (both are unique). */
  matriculeOwners: Map<string, number>;
  eloquantOwners: Map<string, number>;
}

export function validateRoster(roster: Roster): string[] {
  const errors: string[] = [];
  const slugs = new Set(roster.teams.map((t) => t.slug));
  const seen = (key: keyof RosterAgent) => {
    const values = roster.agents.map((a) => a[key]).filter((v): v is string => Boolean(v)).map((v) => v.toLowerCase());
    return values.filter((v, i) => values.indexOf(v) !== i);
  };
  if (!roster.activity) errors.push('"activity" is required');
  for (const [i, agent] of roster.agents.entries()) {
    if (!slugs.has(agent.team)) errors.push(`agent ${i + 1} (${agent.fullName}): unknown team "${agent.team}"`);
    if (!agent.fullName || !agent.salesforceName || !agent.email) errors.push(`agent ${i + 1}: fullName, salesforceName and email are required`);
  }
  for (const key of ['email', 'salesforceName', 'agentEloquant', 'matricule'] as const) {
    for (const value of new Set(seen(key))) errors.push(`${key} "${value}" appears twice in the roster`);
  }
  return errors;
}

export function planRoster(roster: Roster, context: RosterContext): RosterStep[] {
  const matcher = new AgentMatcher(context.agents);
  const claimed = new Set<number>();
  return roster.agents.map((person) => {
    const warnings: string[] = [];
    const teamId = context.teamIds.get(person.team);
    if (teamId === undefined) throw new Error(`Team "${person.team}" does not exist in ${roster.activity}`);

    // The same person may already exist from one source only (Salesforce name or Diabolocom login).
    const candidates = [person.email, person.salesforceName, person.fullName]
      .map((key) => matcher.find(key))
      .filter((a): a is ExistingAgent => Boolean(a) && !claimed.has(a!.id));
    const found = candidates[0];
    const others = [...new Set(candidates.filter((a) => a.id !== found?.id).map((a) => `#${a.id} ${a.fullName}`))];
    if (others.length) warnings.push(`also matches ${others.join(', ')}: left as is, merge by hand if it is the same person`);
    if (found) claimed.add(found.id);

    const desired: AgentFields = { teamId, fullName: person.fullName, salesforceName: person.salesforceName, email: person.email.toLowerCase() };

    const eloquant = person.agentEloquant?.trim();
    if (eloquant) {
      const owner = context.eloquantOwners.get(eloquant);
      if (owner !== undefined && owner !== found?.id) warnings.push(`Eloquant "${eloquant}" already belongs to agent #${owner}: not set`);
      else desired.agentEloquant = eloquant;
    }

    const matricule = person.matricule?.trim();
    if (matricule) {
      const owner = context.matriculeOwners.get(matricule);
      if (!context.employees.has(matricule)) warnings.push(`matricule ${matricule} is not in the staff directory: not set`);
      else if (owner !== undefined && owner !== found?.id) warnings.push(`matricule ${matricule} already belongs to agent #${owner}: not set`);
      else {
        // The roster comes from the HR file; a different matricule was linked automatically by name.
        if (found?.matricule && found.matricule !== matricule) warnings.push(`matricule ${found.matricule} replaced by ${matricule} (its sales follow)`);
        desired.matricule = matricule;
      }
    } else {
      warnings.push('no matricule in the roster');
    }

    if (!found) return { kind: 'create', person: person.fullName, data: desired, warnings };
    const changes = Object.fromEntries(
      Object.entries(desired).filter(([key, value]) => (found as unknown as Record<string, unknown>)[key] !== value),
    ) as Partial<AgentFields>;
    return Object.keys(changes).length
      ? { kind: 'update', person: person.fullName, agentId: found.id, data: changes, warnings }
      : { kind: 'unchanged', person: person.fullName, agentId: found.id, warnings };
  });
}

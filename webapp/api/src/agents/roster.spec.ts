import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ExistingAgent, planRoster, Roster, RosterContext, validateRoster } from './roster';

const roster: Roster = {
  activity: 'inbound-energy',
  teams: [{ slug: 'amine', name: 'Team Amine' }, { slug: 'hamza', name: 'Team Hamza' }],
  agents: [
    { team: 'hamza', fullName: 'Sabrine Berriche', salesforceName: 'Arken Trabelsi', email: 'arken.trabelsi@x.com', agentEloquant: 'arken_trabelsi', matricule: 'EMP-10100' },
    { team: 'amine', fullName: 'Ben Hamouda Najd', salesforceName: 'Hedi Sahli', email: 'hedi.sehli@x.com', agentEloquant: 'hedi_sahli', matricule: 'EMP-10106' },
  ],
};

const agent = (id: number, fields: Partial<ExistingAgent>): ExistingAgent =>
  ({ id, teamId: 9, fullName: '', email: null, salesforceName: null, matricule: null, agentEloquant: null, ...fields });

const context = (agents: ExistingAgent[], extra: Partial<RosterContext> = {}): RosterContext => ({
  agents,
  teamIds: new Map([['amine', 1], ['hamza', 2]]),
  employees: new Set(['EMP-10100', 'EMP-10106']),
  matriculeOwners: new Map(agents.filter((a) => a.matricule).map((a) => [a.matricule!, a.id])),
  eloquantOwners: new Map(),
  ...extra,
});

test('a roster person found by Salesforce name gets the team, the person name and the other identifiers', () => {
  const [sabrine, najd] = planRoster(roster, context([agent(7, { fullName: 'Arken Trabelsi', salesforceName: 'Arken Trabelsi' })]));
  assert.deepEqual(sabrine, {
    kind: 'update', person: 'Sabrine Berriche', agentId: 7, warnings: [],
    data: { teamId: 2, fullName: 'Sabrine Berriche', email: 'arken.trabelsi@x.com', agentEloquant: 'arken_trabelsi', matricule: 'EMP-10100' },
  });
  assert.equal(najd.kind, 'create');
  assert.equal(najd.kind === 'create' && najd.data.teamId, 1);
});

test('an agent already matching everything is left unchanged; a second match is reported, never merged', () => {
  const done = agent(7, { teamId: 2, fullName: 'Sabrine Berriche', salesforceName: 'Arken Trabelsi', email: 'arken.trabelsi@x.com', agentEloquant: 'arken_trabelsi', matricule: 'EMP-10100' });
  const [sabrine] = planRoster(roster, context([done]));
  assert.equal(sabrine.kind, 'unchanged');
  const [, najd] = planRoster(roster, context([agent(3, { fullName: 'Hedi Sehli', email: 'hedi.sehli@x.com' }), agent(4, { fullName: 'Hedi Sahli', salesforceName: 'Hedi Sahli' })]));
  assert.equal(najd.kind === 'update' && najd.agentId, 3);
  assert.match(najd.warnings.join(), /#4 Hedi Sahli/);
});

test('matricules and Eloquant ids owned by another agent, unknown or missing are never forced', () => {
  const steps = planRoster(roster, context([], {
    matriculeOwners: new Map([['EMP-10100', 99]]),
    eloquantOwners: new Map([['hedi_sahli', 98]]),
    employees: new Set(['EMP-10100']),
  }));
  assert.equal(steps[0].kind === 'create' && steps[0].data.matricule, undefined);
  assert.match(steps[0].warnings.join(), /already belongs to agent #99/);
  assert.equal(steps[1].kind === 'create' && steps[1].data.agentEloquant, undefined);
  assert.match(steps[1].warnings.join(), /not in the staff directory/);
});

test('a different matricule linked automatically by name is replaced by the roster one', () => {
  const [sabrine] = planRoster(roster, context([agent(7, { salesforceName: 'Arken Trabelsi', matricule: 'EMP-10110' })], { employees: new Set(['EMP-10100', 'EMP-10110']) }));
  assert.equal(sabrine.kind === 'update' && sabrine.data.matricule, 'EMP-10100');
  assert.match(sabrine.warnings.join(), /EMP-10110 replaced by EMP-10100/);
});

test('the Inbound Energy roster is valid: two teams, 43 people, no identifier twice', () => {
  const file = JSON.parse(readFileSync(path.join(__dirname, '../../config/rosters/inbound-energy.json'), 'utf8')) as Roster;
  assert.deepEqual(validateRoster(file), []);
  assert.deepEqual(file.teams.map((t) => t.slug), ['amine', 'hamza']);
  assert.equal(file.agents.length, 43);
  assert.deepEqual(validateRoster({ ...file, agents: [...file.agents, file.agents[0]] }).length > 0, true);
});

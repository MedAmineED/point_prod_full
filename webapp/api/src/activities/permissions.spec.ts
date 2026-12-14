import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Role } from '@prisma/client';
import { SessionUser } from '../auth/auth.decorators';
import { publicRow } from '../point-prod/point-prod.service';
import { can, canManageAnySales, canManageSales, canViewAnySales, canViewDrafts, canViewSales, isAdminRole, rightsScope, seesLive } from './permissions';

const person = (role: Role, teamIds: number[] = [], rights: Partial<SessionUser['activityAccess'][number]> = {}): SessionUser => ({
  id: 1, matricule: 'X', mustChangePassword: false, name: 'X', email: 'x@x', role, teamIds,
  activityAccess: role === Role.RESPONSABLE ? [{ activityId: 1, canEditAgents: false, canCorrect: false, canPublish: false, canManageTeams: false, canViewSales: false, canManageSales: false, ...rights }] : [],
});

// IT (superadmin) has every admin right too: publish, correct, agents, teams, sales (asked on 13 November).
test('admins, owners and IT may do everything', () => {
  for (const role of [Role.ADMIN, Role.OWNER, Role.SUPERADMIN]) {
    for (const right of ['canEditAgents', 'canCorrect', 'canPublish', 'canManageTeams', 'canViewSales', 'canManageSales'] as const) assert.equal(can(person(role), 1, right), true, `${role} ${right}`);
    assert.equal(canManageSales(person(role), 1), true);
    assert.equal(isAdminRole(role), true);
  }
  assert.equal(isAdminRole(Role.RESPONSABLE), false);
});

test('a responsable only has the rights given, in that activity', () => {
  const user = person(Role.RESPONSABLE, [], { canCorrect: true });
  assert.equal(can(user, 1, 'canCorrect'), true);
  assert.equal(can(user, 1, 'canPublish'), false);
  assert.equal(can(user, 2, 'canCorrect'), false);
});

// Owner capabilities come from the role, not from a named account: any owner has them, nobody else does.
test('an owner has every administrator permission in every activity', () => {
  const owner = person(Role.OWNER);
  for (const activityId of [1, 2]) {
    for (const permission of ['canPublish', 'canCorrect', 'canEditAgents', 'canManageTeams'] as const) {
      assert.equal(can(owner, activityId, permission), true);
    }
    assert.equal(can({ ...owner, role: Role.RESPONSABLE }, activityId, 'canPublish'), false);
  }
});

test('only those who correct or publish see live data', () => {
  assert.equal(seesLive(person(Role.RESPONSABLE), 1), false);
  assert.equal(seesLive(person(Role.RESPONSABLE, [], { canEditAgents: true, canManageTeams: true }), 1), false);
  assert.equal(seesLive(person(Role.RESPONSABLE, [], { canPublish: true }), 1), true);
  assert.equal(seesLive(person(Role.OWNER), 1), true);
  assert.equal(seesLive(person(Role.ADMIN), 1), true);
});

// Owners read every activity's sales; a responsable reads those of the activities an admin opened (asked on 14 December
// for the responsable of the B2B activity). Correcting or publishing does not open the sales list by itself.
test('the sales list is open to admin roles everywhere, and to a responsable where the right was given', () => {
  for (const role of [Role.ADMIN, Role.OWNER, Role.SUPERADMIN]) {
    assert.equal(canViewSales(person(role), 1), true, role);
    assert.equal(canViewAnySales(person(role)), true, role);
  }
  const reader = person(Role.RESPONSABLE, [], { canViewSales: true });
  assert.equal(canViewSales(reader, 1), true);
  assert.equal(canViewSales(reader, 2), false);
  assert.equal(canViewAnySales(reader), true);
  const other = person(Role.RESPONSABLE, [], { canCorrect: true, canPublish: true, canEditAgents: true, canManageTeams: true });
  assert.equal(canViewSales(other, 1), false);
  assert.equal(canViewAnySales(other), false);
});

test('reading the sales does not open the draft point prod: only owners open it explicitly', () => {
  assert.equal(canViewDrafts(person(Role.OWNER)), true);
  assert.equal(canViewDrafts(person(Role.ADMIN)), false);
  assert.equal(canViewDrafts(person(Role.RESPONSABLE, [], { canViewSales: true })), false);
});

// « Gérer les ventes » (asked the same day): the responsable corrects the sales like an admin, and so reads them.
test('the manage right includes the sales list; a mere reader does not correct', () => {
  const manager = person(Role.RESPONSABLE, [], { canManageSales: true });
  assert.equal(canManageSales(manager, 1), true);
  assert.equal(canViewSales(manager, 1), true);
  assert.equal(canManageSales(manager, 2), false);
  assert.equal(canViewAnySales(manager), true);
  assert.equal(canManageAnySales(manager), true);
  const reader = person(Role.RESPONSABLE, [], { canViewSales: true });
  assert.equal(canManageSales(reader, 1), false);
  assert.equal(canManageAnySales(reader), false);
  for (const role of [Role.ADMIN, Role.OWNER, Role.SUPERADMIN]) assert.equal(canManageAnySales(person(role)), true, role);
});

// The role guard runs before the right is checked: the sales routes must let the role in.
test('the sales routes let responsables in', () => {
  const { readFileSync } = require('node:fs') as typeof import('node:fs');
  const path = require('node:path') as typeof import('node:path');
  for (const file of ['activities/sales.controller.ts', 'b2b/b2b.controller.ts']) {
    const source = readFileSync(path.join(__dirname, '..', '..', 'src', file), 'utf8');
    const decorator = source.match(/@Roles\([^)]*\)\s*@Controller/)?.[0] ?? '';
    assert.ok(decorator.includes('Role.RESPONSABLE'), `${file}: ${decorator}`);
  }
});

test('a team leader acts on their teams, a responsable without a team on the whole activity', () => {
  assert.deepEqual(rightsScope(person(Role.RESPONSABLE, [2, 9]), [1, 2]), [2]);
  assert.equal(rightsScope(person(Role.RESPONSABLE, [9]), [1, 2]), undefined);
  assert.equal(rightsScope(person(Role.ADMIN, [2]), [1, 2]), undefined);
});

test('a public row has no email or matricule, nor the keys an extension keeps private', () => {
  const row = publicRow({ agentId: 1, matricule: 'EMP-1', name: 'A', email: 'a@x', teamId: 1, teamName: 'T', lead: 3 });
  assert.deepEqual(row, { agentId: 1, name: 'A', teamId: 1, teamName: 'T', lead: 3 });
  assert.deepEqual(publicRow({ ...row, matricule: null, email: null, raw: 2 }, ['raw']), row);
});

// Owners have every admin right: a route opened to admins must be opened to owners too.
test('every @Roles that lets admins in lets owners in', () => {
  const { readdirSync, readFileSync } = require('node:fs') as typeof import('node:fs');
  const path = require('node:path') as typeof import('node:path');
  const root = path.join(__dirname, '..', '..', 'src');
  const missing: string[] = [];
  const walk = (dir: string): void => readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) return walk(file);
    if (!e.name.endsWith('.ts') || e.name.endsWith('.spec.ts')) return;
    for (const [decorator] of readFileSync(file, 'utf8').matchAll(/@Roles\([^)]*\)/g)) {
      if (decorator.includes('Role.ADMIN') && !(decorator.includes('Role.OWNER') && decorator.includes('Role.SUPERADMIN'))) missing.push(`${path.relative(root, file)}: ${decorator}`);
    }
  });
  walk(root);
  assert.deepEqual(missing, []);
});

// IT (superadmin) also chooses manual, scheduled or automatic publication (asked on 11 November).
test('admins, owners and IT may set how a point prod is published', () => {
  const { readFileSync } = require('node:fs') as typeof import('node:fs');
  const path = require('node:path') as typeof import('node:path');
  const source = readFileSync(path.join(__dirname, '..', '..', 'src', 'activities', 'manage-activities.controller.ts'), 'utf8');
  const decorator = source.match(/(@Roles\([^)]*\))\s*@Put\(':id\/publishing'\)/)?.[1] ?? '';
  for (const role of ['Role.ADMIN', 'Role.OWNER', 'Role.SUPERADMIN']) assert.ok(decorator.includes(role), `${role} missing in ${decorator}`);
});

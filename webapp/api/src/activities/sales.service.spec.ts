import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { SessionUser } from '../auth/auth.decorators';
import { ActivitiesService } from './activities.service';
import { SalesService } from './sales.service';

const person = (role: Role, teamIds: number[] = [], rights: Partial<SessionUser['activityAccess'][number]> = {}): SessionUser => ({
  id: 4, matricule: 'EMP-X', role, name: 'X', email: 'x@example.test', mustChangePassword: false, teamIds,
  activityAccess: role === Role.RESPONSABLE ? [{ activityId: 1, canEditAgents: false, canCorrect: false, canPublish: false, canManageTeams: false, canViewSales: false, canManageSales: false, ...rights }] : [],
});

/** Two teams: agent 7 (team 1) owns sale 1, agent 8 (team 2) owns sale 2; sale 3 has no agent. */
function fixture() {
  const agents = [{ id: 7, teamId: 1, fullName: 'Un', matricule: 'EMP-7', deletedAt: null }, { id: 8, teamId: 2, fullName: 'Deux', matricule: 'EMP-8', deletedAt: null }];
  const day = new Date('2026-11-04T00:00:00Z');
  const sales: any[] = [1, 2, 3].map((id) => ({ id, activityId: 1, agentId: id === 3 ? null : id === 1 ? 7 : 8, externalId: `S-${id}`, agentName: 'Qui', opportunityName: 'Box', saleDate: day, removedAt: null, removedReason: null, reassignedAt: null, removedBy: null }));
  const view = (s: any) => ({ ...s, agent: agents.find((a) => a.id === s.agentId) ?? null });
  const inScope = (s: any, where: any) => !where.agent || (s.agentId !== null && where.agent.teamId.in.includes(agents.find((a) => a.id === s.agentId)!.teamId));
  const journal: string[] = [];
  const prisma = {
    activity: { findUnique: async () => ({ id: 1, slug: 'telco', name: 'Telco', definition: 'telco', active: true }) },
    team: { findMany: async () => [{ id: 1 }, { id: 2 }] },
    sale: {
      findFirst: async ({ where }: any) => { const s = sales.find((x) => x.id === where.id && x.activityId === where.activityId && inScope(x, where)); return s ? view(s) : null; },
      update: async ({ where, data }: any) => { const s = sales.find((x) => x.id === where.id)!; Object.assign(s, data); return view(s); },
    },
    agent: { findFirst: async ({ where }: any) => agents.find((a) => a.id === where.id && (!where.team.id || where.team.id.in.includes(a.teamId))) ?? null },
    saleComment: { create: async ({ data }: any) => ({ id: 1, text: data.text, createdAt: new Date(), user: { name: 'X' } }) },
    pointProd: { updateMany: async () => ({ count: 0 }) },
  };
  const audit = { describe: (entry: any) => { journal.push(entry.action); } };
  return { service: new SalesService(prisma as any, new ActivitiesService(prisma as any), audit as any), sales, journal };
}

test('a responsable with the sales list only, or with other rights, cannot change a sale', async () => {
  const { service, journal } = fixture();
  await assert.rejects(service.remove('telco', 1, 'erreur', person(Role.RESPONSABLE, [], { canViewSales: true })), ForbiddenException);
  await assert.rejects(service.comment('telco', 1, 'note', person(Role.RESPONSABLE, [], { canCorrect: true, canPublish: true, canEditAgents: true })), ForbiddenException);
  assert.deepEqual(journal, []);
});

// Asked on 14 December for the responsable of the B2B activity: correct the sales like an admin.
test('a responsable with « Gérer les ventes » removes, restores, reassigns and comments, each written to the journal', async () => {
  const { service, sales, journal } = fixture();
  const manager = person(Role.RESPONSABLE, [], { canManageSales: true });
  const removed = await service.remove('telco', 1, 'saisie en double', manager);
  assert.ok(removed.removedAt);
  assert.equal(sales[0].removedReason, 'saisie en double');
  await service.restore('telco', 1, manager);
  assert.equal(sales[0].removedAt, null);
  await service.reassign('telco', 3, 8, manager);
  assert.equal(sales[2].agentId, 8);
  assert.equal((await service.comment('telco', 2, 'vu avec le client', manager)).text, 'vu avec le client');
  assert.deepEqual(journal, ['sale.remove', 'sale.restore', 'sale.reassign', 'sale.comment']);
});

test('a team leader only reaches the sales of their teams, and gives a sale to their own agents only', async () => {
  const { service, sales } = fixture();
  const leader = person(Role.RESPONSABLE, [1], { canManageSales: true });
  await assert.rejects(service.remove('telco', 2, 'autre équipe', leader), NotFoundException);
  await assert.rejects(service.remove('telco', 3, 'sans agent', leader), NotFoundException);
  await assert.rejects(service.reassign('telco', 1, 8, leader), NotFoundException);
  await service.remove('telco', 1, 'erreur', leader);
  assert.ok(sales[0].removedAt);
  const admin = person(Role.ADMIN);
  await service.reassign('telco', 2, 7, admin);
  assert.equal(sales[1].agentId, 7);
});

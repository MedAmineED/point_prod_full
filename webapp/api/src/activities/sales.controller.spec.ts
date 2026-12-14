import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { SessionUser } from '../auth/auth.decorators';
import { ActivitiesService } from './activities.service';
import { SalesController } from './sales.controller';

const person = (role: Role, matricule = 'EMP-OTHER', teamIds: number[] = [], access: Partial<SessionUser['activityAccess'][number]>[] = []): SessionUser => ({
  id: 4, matricule, role, name: 'Reader', email: 'reader@example.test', mustChangePassword: false, teamIds,
  activityAccess: access.map((a) => ({ activityId: 1, canEditAgents: false, canCorrect: false, canPublish: false, canManageTeams: false, canViewSales: false, canManageSales: false, ...a })),
});
const reader = (teamIds: number[] = []) => person(Role.RESPONSABLE, 'EMP-RESP', teamIds, [{ activityId: 1, canViewSales: true }]);

function fixture() {
  const date = new Date('2026-11-04T00:00:00Z');
  // Agent 7 is in team 1, agent 8 in team 2; every tenth sale has no agent: 42 / 5 / 5 of the 52.
  const agentOf = (index: number) => (index % 10 === 9 ? null : index % 5 === 4 ? 8 : 7);
  const teamOf: Record<number, number> = { 7: 1, 8: 2 };
  const records = Array.from({ length: 52 }, (_, index) => ({ id: index + 1, activityId: 1, saleDate: date, agentId: agentOf(index), agentName: 'Agent', agentMatricule: 'EMP-1', phone: '0600000000', opportunityName: index === 0 ? 'Cyber Pack' : 'Box', recordType: index === 1 ? 'Mobile' : null, isCyber: index === 0, externalId: `SALE-${index + 1}` }));
  records.push({ ...records[0], id: 53, activityId: 2 });
  records.push({ ...records[0], id: 54, saleDate: new Date('2026-11-03T00:00:00Z') });
  let queries = 0;
  let agentWhere: any = null;
  const inScope = (row: any, where: any) => !where.agent || (row.agentId !== null && where.agent.teamId.in.includes(teamOf[row.agentId]));
  const matching = (where: any) => records.filter((row) => row.activityId === where.activityId && row.saleDate.getTime() === where.saleDate.getTime() && inScope(row, where));
  const prisma = {
    activity: { findUnique: async () => { queries++; return { id: 1, slug: 'telco', name: 'Telco', definition: 'telco', active: true }; } },
    team: { findMany: async () => [{ id: 1 }, { id: 2 }] },
    agent: { findMany: async ({ where }: any) => { agentWhere = where; return [{ id: 7, fullName: 'Agent', team: { name: 'Équipe 1' } }]; } },
    sale: {
      count: async ({ where }: any) => { queries++; return matching(where).filter((row: any) => !where.removedAt || row.removedAt).length; },
      findMany: async ({ where, skip, take, orderBy }: any) => {
        queries++;
        assert.deepEqual(orderBy, { id: 'desc' });
        return matching(where).sort((a, b) => b.id - a.id).slice(skip, skip + take);
      },
    },
  };
  const controller = new SalesController(prisma as any, new ActivitiesService(prisma as any), { timeZone: 'Africa/Tunis' } as any);
  return { list: controller.list.bind(controller), queries: () => queries, agentWhere: () => agentWhere };
}

// Owner capabilities come from the role, not from a named account; admins also manage the sales.
test('sales data is denied to a responsable without the sales right before querying any activity or sale', async () => {
  for (const user of [person(Role.RESPONSABLE), person(Role.RESPONSABLE, 'EMP-RESP', [], [{ activityId: 1, canCorrect: true, canPublish: true }])]) {
    const { list, queries } = fixture();
    await assert.rejects(list('telco', '2026-11-04', '1', user), ForbiddenException);
    assert.equal(queries(), 0);
  }
});

test('a responsable with the sales right in another activity only is refused after the activity lookup', async () => {
  const { list, queries } = fixture();
  await assert.rejects(list('telco', '2026-11-04', '1', person(Role.RESPONSABLE, 'EMP-RESP', [], [{ activityId: 2, canViewSales: true }])), ForbiddenException);
  assert.equal(queries(), 1);
});

// Asked on 14 December for the responsable of the B2B activity: the sales list, read-only, of their activities.
test('a responsable of the whole activity reads every sale of the day, without the actions of an admin', async () => {
  const page = await fixture().list('telco', '2026-11-04', '1', reader());
  assert.equal(page.total, 52);
  assert.equal(page.canManage, false);
  assert.deepEqual(page.agents, []);
  assert.equal(page.sales[0].kind, '—');
});

test('a responsable with « Gérer les ventes » gets the admin actions, and gives a sale to the agents of their scope only', async () => {
  const manager = (teamIds: number[] = []) => person(Role.RESPONSABLE, 'EMP-RESP', teamIds, [{ activityId: 1, canManageSales: true }]);
  const whole = fixture();
  const page = await whole.list('telco', '2026-11-04', '1', manager());
  assert.equal(page.canManage, true);
  assert.equal(page.total, 52);
  assert.deepEqual(page.agents.map((a: any) => a.fullName), ['Agent']);
  assert.equal(whole.agentWhere().team.id, undefined);
  const leader = fixture();
  assert.equal((await leader.list('telco', '2026-11-04', '1', manager([2]))).total, 5);
  assert.deepEqual(leader.agentWhere().team.id, { in: [2] });
});

test('a team leader reads the sales of their teams\' agents only', async () => {
  assert.equal((await fixture().list('telco', '2026-11-04', '1', reader([1]))).total, 42);
  const second = await fixture().list('telco', '2026-11-04', '1', reader([2]));
  assert.equal(second.total, 5);
  assert.equal(second.dayTotal, 5);
  assert.ok(second.sales.every((sale: any) => sale.agentId === 8));
  // A team of another activity does not narrow the view: the responsable sees the whole activity.
  assert.equal((await fixture().list('telco', '2026-11-04', '1', reader([9]))).total, 52);
});

test('an owner sees only the selected activity and day, with stable pages of at most 50 sales, each with its kind', async () => {
  const { list } = fixture();
  const owner = person(Role.OWNER);
  const first = await list('telco', '2026-11-04', '1', owner);
  assert.equal(first.total, 52);
  assert.equal(first.pageSize, 50);
  assert.equal(first.totalPages, 2);
  assert.equal(first.sales.length, 50);
  assert.equal(first.sales[0].id, 52);
  assert.equal(first.sales[49].id, 3);
  assert.equal(first.sales[0].kind, '—');
  const second = await list('telco', '2026-11-04', '2', owner);
  assert.deepEqual(second.sales.map((sale: any) => sale.id), [2, 1]);
  assert.deepEqual(second.sales.map((sale: any) => sale.kind), ['Mobile', 'Cybersécurité']);
  assert.equal(second.date, '2026-11-04');
});

test('owners and admins manage the sales and get the agents a sale can be given to', async () => {
  const owner = await fixture().list('telco', '2026-11-04', '1', person(Role.OWNER));
  assert.equal(owner.canManage, true);
  assert.deepEqual(owner.agents.map((a: any) => a.fullName), ['Agent']);
  assert.equal(owner.removed, 0);
  assert.equal(owner.sales[0].comments, 0);
  const admin = await fixture().list('telco', '2026-11-04', '1', person(Role.ADMIN));
  assert.equal(admin.canManage, true);
  assert.deepEqual(admin.agents.map((a: any) => a.fullName), ['Agent']);
});

test('empty days and pages beyond the last page do not return unrelated sales', async () => {
  const { list } = fixture();
  const user = person(Role.OWNER);
  const empty = await list('telco', '2026-11-02', undefined, user);
  assert.equal(empty.total, 0);
  assert.equal(empty.page, 1);
  assert.deepEqual(empty.sales, []);
  assert.deepEqual((await list('telco', '2026-11-04', '3', user)).sales, []);
});

test('invalid dates and pagination are rejected before any database query', async () => {
  const { list, queries } = fixture();
  const user = person(Role.OWNER);
  for (const day of ['garbage', '2026-02-31', '2026-13-01']) await assert.rejects(list('telco', day, '1', user), BadRequestException);
  for (const page of ['0', '-1', '1.5', 'abc', '999999999999999999999']) await assert.rejects(list('telco', '2026-11-04', page, user), BadRequestException);
  assert.equal(queries(), 0);
});

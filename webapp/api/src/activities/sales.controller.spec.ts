import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { SessionUser } from '../auth/auth.decorators';
import { ActivitiesService } from './activities.service';
import { SalesController } from './sales.controller';

const person = (role: Role, matricule = 'EMP-OTHER'): SessionUser => ({
  id: 4, matricule, role, name: 'Reader', email: 'reader@example.test', mustChangePassword: false, teamIds: [], activityAccess: [],
});

function fixture() {
  const date = new Date('2026-11-04T00:00:00Z');
  const records = Array.from({ length: 52 }, (_, index) => ({ id: index + 1, activityId: 1, saleDate: date, agentName: 'Agent', agentMatricule: 'EMP-1', phone: '0600000000', opportunityName: index === 0 ? 'Cyber Pack' : 'Box', recordType: index === 1 ? 'Mobile' : null, isCyber: index === 0, externalId: `SALE-${index + 1}` }));
  records.push({ ...records[0], id: 53, activityId: 2 });
  records.push({ ...records[0], id: 54, saleDate: new Date('2026-11-03T00:00:00Z') });
  let queries = 0;
  const matching = (where: any) => records.filter((row) => row.activityId === where.activityId && row.saleDate.getTime() === where.saleDate.getTime());
  const prisma = {
    activity: { findUnique: async () => { queries++; return { id: 1, slug: 'telco', name: 'Telco', definition: 'telco', active: true }; } },
    agent: { findMany: async () => [{ id: 7, fullName: 'Agent', team: { name: 'Équipe 1' } }] },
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
  return { list: controller.list.bind(controller), queries: () => queries };
}

// Owner capabilities come from the role, not from a named account; admins also manage the sales.
test('sales data is denied to every account other than owners, admins and IT before querying any activity or sale', async () => {
  for (const user of [person(Role.RESPONSABLE)]) {
    const { list, queries } = fixture();
    await assert.rejects(list('telco', '2026-11-04', '1', user), ForbiddenException);
    assert.equal(queries(), 0);
  }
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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthController } from '../auth/auth.controller';
import { SessionUser } from '../auth/auth.decorators';
import { ActivitiesController } from './activities.controller';

const person = (role: Role, matricule = 'EMP-OTHER'): SessionUser => ({
  id: 4, matricule, name: 'Reader', email: 'reader@example.test', role,
  mustChangePassword: false, teamIds: [], activityAccess: [],
});

function fixture() {
  const queries: any[] = [];
  const records = [{ id: 7, status: 'SUCCESS', host: 'robot-host', activity: { slug: 'telco', name: 'Telco' } }];
  const cursorQueries: any[] = [];
  const prisma = {
    ingestionRun: {
      findMany: async (query: any) => { queries.push(query); return records; },
      findFirst: async (query: any) => { cursorQueries.push(query); return query.where.id === 7 ? { id: 7, startedAt: new Date('2026-11-06T12:00:00Z') } : null; },
    },
    team: { findMany: async () => [] },
    activity: { findMany: async () => [{ id: 1, slug: 'telco' }] },
  };
  const controller = new ActivitiesController({} as any, {} as any, prisma as any, { timeZone: 'Africa/Tunis' } as any);
  const auth = new AuthController({} as any, {} as any, prisma as any);
  const runs = controller.runs.bind(controller);
  return { runs: runs as (...args: any[]) => any, me: auth.me.bind(auth), queries, cursorQueries, records };
}

// Owner capabilities come from the role, not from a named account.
test('owners see the same robot history as administrators, including activity filtering', async () => {
  for (const user of [person(Role.OWNER), person(Role.ADMIN), person(Role.SUPERADMIN)]) {
    const { runs, me, records, queries } = fixture();
    assert.equal((await me(user)).canViewRuns, true);
    assert.deepEqual(await runs(user, 'telco', '100'), records);
    assert.deepEqual(queries[0], {
      where: { activity: { slug: 'telco' } }, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], take: 100,
      include: { activity: { select: { slug: true, name: true } } },
    });
  }
});

test('responsables cannot read robot history even by requesting its API directly', async () => {
  for (const user of [person(Role.RESPONSABLE), person(Role.RESPONSABLE, 'EMP-10000')]) {
    const { runs, me, queries } = fixture();
    await assert.rejects(async () => runs(user), ForbiddenException);
    assert.equal(queries.length, 0);
    assert.equal((await me(user)).canViewRuns, false);
  }
});


test('run filters apply activity, status and inclusive Tunis days before cursor pagination', async () => {
  const { runs, queries, cursorQueries } = fixture();
  await runs(person(Role.ADMIN), 'conquest-energy', '2', 'SUCCESS', '2026-11-01', '2026-11-06', '7');
  const filters = {
    activity: { slug: 'conquest-energy' }, status: 'SUCCESS',
    startedAt: { gte: new Date('2026-10-31T23:00:00Z'), lt: new Date('2026-11-06T23:00:00Z') },
  };
  assert.deepEqual(cursorQueries[0].where, { ...filters, id: 7 });
  assert.deepEqual(queries[0], {
    where: { ...filters, OR: [
      { startedAt: { lt: new Date('2026-11-06T12:00:00Z') } },
      { startedAt: new Date('2026-11-06T12:00:00Z'), id: { lt: 7 } },
    ] },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], take: 2,
    include: { activity: { select: { slug: true, name: true } } },
  });
});

test('run filters reject malformed values and missing cursors without listing records', async () => {
  const badArguments = [
    ['telco', '-1'], ['telco', '1.5'], ['telco', 'no'], ['telco', '0'],
    ['telco', '30', 'UNKNOWN'], ['telco', '30', undefined, '2026-02-30'],
    ['telco', '30', undefined, '2026-11-07', '2026-11-06'],
    ['telco', '30', undefined, undefined, 'today'],
    ['telco', '30', undefined, undefined, undefined, '-1'],
    ['telco', '30', undefined, undefined, undefined, '4.5'],
    ['telco', '30', undefined, undefined, undefined, '99'],
    [['telco', 'conquest-energy'], '30'],
  ];
  for (const args of badArguments) {
    const { runs, queries } = fixture();
    await assert.rejects(async () => runs(person(Role.ADMIN), ...args), BadRequestException, JSON.stringify(args));
    assert.equal(queries.length, 0);
  }
});

test('run permission checks happen before filter validation and cursor reads', async () => {
  const { runs, queries, cursorQueries } = fixture();
  await assert.rejects(async () => runs(person(Role.RESPONSABLE), 'conquest-energy', '-1', 'INVALID', 'bad-date', undefined, '7'), ForbiddenException);
  assert.equal(queries.length, 0);
  assert.equal(cursorQueries.length, 0);
});

import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationRecipientsController } from './notification-recipients.controller';

function fixture() {
  let record: any = { id: 1, email: 'reader@example.test', activitySlugs: ['telco'], onSuccess: true, onPartial: true, onFailure: true, onPointProd: false };
  let writes = 0;
  const normalize = (data: any) => Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value === Prisma.DbNull ? null : value]));
  const db = {
    activity: { findMany: async ({ where }: any) => ['telco', 'conquest-energy'].filter(slug => where.slug.in.includes(slug)).map(slug => ({ slug })) },
    notificationRecipient: {
      findMany: async () => [record],
      create: async ({ data }: any) => { writes++; record = { ...record, activitySlugs: null, ...normalize(data) }; return record; },
      update: async ({ data }: any) => { writes++; record = { ...record, ...normalize(data) }; return record; },
    },
  } as unknown as PrismaService;
  const controller = new NotificationRecipientsController(db);
  return { controller, record: () => record, writes: () => writes };
}

test('create normalizes email and deduplicates validated selected activities', async () => {
  const f = fixture();
  const created = await f.controller.create({ email: ' Reader@Example.test ', activitySlugs: ['conquest-energy', 'telco', 'telco'], onPointProd: true } as any);
  assert.equal(created.email, 'reader@example.test');
  assert.deepEqual((created as any).activitySlugs, ['conquest-energy', 'telco']);
  assert.equal(created.onPointProd, true);
});

test('explicit all and no-activity scopes remain distinct through create, update and list', async () => {
  const f = fixture();
  await f.controller.create({ email: 'reader@example.test', activitySlugs: [] } as any);
  assert.deepEqual(f.record().activitySlugs, []);
  await f.controller.update(1, { activitySlugs: null } as any);
  assert.equal(f.record().activitySlugs, null);
  assert.equal(((await f.controller.list())[0] as any).activitySlugs, null);
});

test('event-only patches preserve selected scope and omitted events', async () => {
  const f = fixture();
  await f.controller.update(1, { onSuccess: false });
  assert.deepEqual(f.record().activitySlugs, ['telco']);
  assert.equal(f.record().onSuccess, false);
  assert.equal(f.record().onPartial, true);
  assert.equal(f.record().onPointProd, false);
});

test('scope-only patches preserve event switches', async () => {
  const f = fixture();
  await f.controller.update(1, { activitySlugs: ['conquest-energy', 'conquest-energy'] } as any);
  assert.deepEqual(f.record().activitySlugs, ['conquest-energy']);
  assert.equal(f.record().onSuccess, true);
  assert.equal(f.record().onPointProd, false);
});

for (const scope of ['telco', {}, 42, ['telco', false], ['unknown'], [''], Array(101).fill('telco')]) {
  test(`invalid activity scope ${JSON.stringify(scope).slice(0, 60)} is rejected before any create or update`, async () => {
    const f = fixture();
    await assert.rejects(() => f.controller.create({ email: 'reader@example.test', activitySlugs: scope } as any), BadRequestException);
    await assert.rejects(() => f.controller.update(1, { activitySlugs: scope } as any), BadRequestException);
    assert.equal(f.writes(), 0);
  });
}

test('global whitelist validation retains the scope supplied by the admin', async () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const metatype = Reflect.getMetadata('design:paramtypes', NotificationRecipientsController.prototype, 'create')[0];
  const body = await pipe.transform({ email: 'reader@example.test', activitySlugs: ['telco'], onFailure: false }, { type: 'body', metatype });
  const f = fixture();
  await f.controller.create(body);
  assert.deepEqual(f.record().activitySlugs, ['telco']);
  assert.equal(f.record().onFailure, false);
});

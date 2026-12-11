import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PointProdStatus, PublishMode } from '@prisma/client';
import { ActivitiesService } from '../activities/activities.service';
import { AppConfig } from '../config/app-config';
import { MailService, Notification } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { PointProdService } from './point-prod.service';
import { describePublishing, hasNews, isProductionDay, nextPublication, normalizeTimes, publishingView, scheduledSlotDecision } from './publish-schedule';
import { PublishSchedulerService } from './publish-scheduler.service';

const TZ = 'Africa/Tunis'; // UTC+1 in November
const at = (iso: string) => new Date(iso);
const day = (state: Partial<{ status: PointProdStatus; lastDataAt: Date | null; publishedAt: Date | null; changedSincePublish: boolean }>) => ({
  status: PointProdStatus.DRAFT, lastDataAt: null, publishedAt: null, changedSincePublish: false, ...state,
});

test('chosen times are stored valid, once each and in order', () => {
  assert.deepEqual(normalizeTimes(['17:00', '10:30', ' 13:00', '10:30']), ['10:30', '13:00', '17:00']);
  assert.throws(() => normalizeTimes(['9:00']), /Heure invalide/);
  assert.throws(() => normalizeTimes(['24:00']), /Heure invalide/);
  assert.throws(() => normalizeTimes('10:00'), /liste/);
  assert.throws(() => normalizeTimes(Array.from({ length: 13 }, (_, i) => `${String(i + 8).padStart(2, '0')}:00`)), /au plus/);
});

test('every chosen time publishes the latest figures once, new or not', () => {
  const times = ['16:15', '16:20'];
  const publish = (slot: string) => ({ slot, action: 'publish' });
  const fresh = day({ lastDataAt: at('2026-11-11T12:05:00Z') });
  // 16:10 in Tunis: no time reached yet.
  assert.equal(scheduledSlotDecision(times, fresh, at('2026-11-11T15:10:00Z'), TZ), null);
  assert.deepEqual(scheduledSlotDecision(times, fresh, at('2026-11-11T15:15:00Z'), TZ), publish('16:15'));
  // Published at 16:15 by the schedule: nothing more at 16:17...
  const after1615 = day({ status: PointProdStatus.PUBLISHED, publishedAt: at('2026-11-11T15:15:54Z'), lastDataAt: at('2026-11-11T12:05:00Z') });
  assert.equal(scheduledSlotDecision(times, after1615, at('2026-11-11T15:17:00Z'), TZ), null);
  // ...but 16:20 publishes again although no robot run came in since (the 11 November case).
  assert.deepEqual(scheduledSlotDecision(times, after1615, at('2026-11-11T15:20:00Z'), TZ), publish('16:20'));
  // Someone pressed Publier at 16:20 or later: that time is already honoured.
  const manual = day({ status: PointProdStatus.PUBLISHED, publishedAt: at('2026-11-11T15:20:30Z'), lastDataAt: at('2026-11-11T12:05:00Z') });
  assert.equal(scheduledSlotDecision(times, manual, at('2026-11-11T15:21:00Z'), TZ), null);
  // API down at 16:15 and 16:20, back at 16:40: caught up once, with the latest time.
  assert.deepEqual(scheduledSlotDecision(times, fresh, at('2026-11-11T15:40:00Z'), TZ), publish('16:20'));
  // Yesterday's publication does not count for today's times.
  const yesterday = day({ status: PointProdStatus.PUBLISHED, publishedAt: at('2026-11-10T17:00:00Z'), lastDataAt: at('2026-11-11T12:05:00Z') });
  assert.deepEqual(scheduledSlotDecision(times, yesterday, at('2026-11-11T15:15:00Z'), TZ), publish('16:15'));
  // Nothing received today: nothing to publish, said in the journal.
  assert.deepEqual(scheduledSlotDecision(times, null, at('2026-11-11T15:15:00Z'), TZ), { slot: '16:15', action: 'no-data' });
});

test('automatic publication follows changed figures, not every unchanged robot run', () => {
  const published = { status: PointProdStatus.PUBLISHED, publishedAt: at('2026-11-11T09:00:00Z'), lastDataAt: at('2026-11-11T10:00:00Z') };
  assert.equal(hasNews(day({ ...published, changedSincePublish: false })), false);
  assert.equal(hasNews(day({ ...published, changedSincePublish: true })), true);
  assert.equal(hasNews(day({ lastDataAt: at('2026-11-11T10:00:00Z') })), true);
  assert.equal(hasNews(day({})), false);
});

test('chosen times apply every production day, Monday to Saturday, never on Sunday', () => {
  // 2026-11-14 is a Saturday, 2026-11-15 a Sunday, 2026-11-16 a Monday.
  assert.equal(isProductionDay(TZ, at('2026-11-14T10:00:00Z')), true);
  assert.equal(isProductionDay(TZ, at('2026-11-15T10:00:00Z')), false);
  assert.equal(isProductionDay(TZ, at('2026-11-16T10:00:00Z')), true);
  // Sunday 23:30 UTC is already Monday 00:30 in Tunis.
  assert.equal(isProductionDay(TZ, at('2026-11-15T23:30:00Z')), true);
  const fresh = day({ lastDataAt: at('2026-11-15T09:00:00Z') });
  assert.equal(scheduledSlotDecision(['10:30'], fresh, at('2026-11-15T10:00:00Z'), TZ), null);
  const monday = day({ lastDataAt: at('2026-11-16T09:00:00Z') });
  assert.deepEqual(scheduledSlotDecision(['10:30'], monday, at('2026-11-16T10:00:00Z'), TZ), { slot: '10:30', action: 'publish' });
});

test('the next publication is later today, or the first time of the next production day', () => {
  const times = ['10:30', '13:00'];
  assert.deepEqual(nextPublication(times, at('2026-11-11T10:00:00Z'), TZ), { date: '2026-11-11', time: '13:00' }); // Wednesday 11:00
  assert.deepEqual(nextPublication(times, at('2026-11-11T13:00:00Z'), TZ), { date: '2026-11-12', time: '10:30' }); // Wednesday 14:00 → Thursday
  assert.deepEqual(nextPublication(times, at('2026-11-14T15:00:00Z'), TZ), { date: '2026-11-16', time: '10:30' }); // Saturday evening → Monday
  assert.deepEqual(nextPublication(times, at('2026-11-15T08:00:00Z'), TZ), { date: '2026-11-16', time: '10:30' }); // Sunday → Monday
  assert.equal(nextPublication([], at('2026-11-11T10:00:00Z'), TZ), null);
});

test('settings read back with the next time and a journal wording', () => {
  assert.deepEqual(publishingView({ publishMode: PublishMode.SCHEDULED, publishTimes: ['10:30', '13:00', 'x'] }, at('2026-11-11T10:00:00Z'), TZ),
    { mode: 'SCHEDULED', times: ['10:30', '13:00'], days: [1, 2, 3, 4, 5, 6], next: { date: '2026-11-11', time: '13:00' } });
  assert.deepEqual(publishingView({ publishMode: PublishMode.MANUAL, publishTimes: null }, at('2026-11-11T10:00:00Z'), TZ), { mode: 'MANUAL', times: [], days: [1, 2, 3, 4, 5, 6], next: null });
  assert.equal(describePublishing(PublishMode.SCHEDULED, ['10:30', '13:00', '17:00']), 'programmée du lundi au samedi à 10:30, 13:00 et 17:00');
  assert.equal(describePublishing(PublishMode.MANUAL, []), 'manuelle');
});

/** A database where the day's point prod and the journal are kept, the rest is empty. */
function fakeDb(activity: Record<string, unknown>, initial: ReturnType<typeof day> | null) {
  const state = { pointProd: initial as (ReturnType<typeof day> & { publishedById?: number | null }) | null, journal: [] as any[] };
  const db = {
    activity: { findUnique: async () => activity, findMany: async ({ where }: any) => (activity.active && activity.publishMode === where.publishMode ? [activity] : []) },
    pointProd: {
      findUnique: async () => state.pointProd,
      upsert: async ({ update }: any) => { state.pointProd = { ...(state.pointProd ?? day({})), ...update }; return state.pointProd; },
    },
    ingestionRun: { findFirst: async () => null },
    agent: { findMany: async () => [] }, sale: { findMany: async () => [] }, leadStat: { findMany: async () => [] },
    agentCorrection: { findMany: async () => [] }, dayKpi: { findMany: async () => [] }, kpiOverride: { findMany: async () => [] },
    auditLog: { createMany: async ({ data }: any) => { state.journal.push(...data); } },
  } as unknown as PrismaService;
  return { db, state };
}

test('the scheduler publishes at the chosen time as "Publication automatique", once', async () => {
  const activity = { id: 3, slug: 'inbound-energy', name: 'Inbound Energy', definition: 'energy', active: true, publishMode: PublishMode.SCHEDULED, publishTimes: ['10:30'] };
  const { db, state } = fakeDb(activity, day({ lastDataAt: at('2026-11-11T08:50:00Z') }));
  const notices: Notification[] = [];
  const config = { timeZone: TZ, webUrl: 'https://example.test' } as AppConfig;
  const pointProd = new PointProdService(db, new ActivitiesService(db), { notify: async (n: Notification) => { notices.push(n); } } as MailService, config);
  pointProd.today = () => '2026-11-11';
  const scheduler = new PublishSchedulerService(db, pointProd, config);

  assert.deepEqual(await scheduler.tick(at('2026-11-11T09:00:00Z')), []); // 10:00, before the time
  // The day's state as it would be just before 10:30, then the time is reached.
  state.pointProd = day({ lastDataAt: at('2026-11-11T09:20:00Z') });
  assert.deepEqual(await scheduler.tick(at('2026-11-11T09:31:00Z')), ['inbound-energy']);
  assert.equal(state.pointProd?.status, PointProdStatus.PUBLISHED);
  assert.equal(state.pointProd?.publishedById, null);
  assert.equal(notices.length, 1);
  assert.equal(state.journal.length, 1);
  assert.equal(state.journal[0].userName, 'Publication automatique');
  assert.equal(state.journal[0].action, 'point-prod.publish.auto');
  assert.match(state.journal[0].summary, /heure programmée 10:30/);

  // Same time again a minute later: the publication is already after 10:30.
  state.pointProd = { ...state.pointProd!, publishedAt: at('2026-11-11T09:31:00Z') };
  assert.deepEqual(await scheduler.tick(at('2026-11-11T09:32:00Z')), []);
});

test('after a robot run, only activities on automatic publication publish', async () => {
  for (const [mode, expected] of [[PublishMode.AUTO, 1], [PublishMode.MANUAL, 0], [PublishMode.SCHEDULED, 0]] as const) {
    const activity = { id: 3, slug: 'inbound-energy', name: 'Inbound Energy', definition: 'energy', active: true, publishMode: mode, publishTimes: null };
    const { db, state } = fakeDb(activity, day({ lastDataAt: at('2026-11-11T09:20:00Z') }));
    const notices: Notification[] = [];
    const pointProd = new PointProdService(db, new ActivitiesService(db), { notify: async (n: Notification) => { notices.push(n); } } as MailService, { timeZone: TZ } as AppConfig);
    await pointProd.afterRun(3, at('2026-11-11T10:00:00Z')); // a Wednesday
    assert.equal(notices.length, expected, mode);
    assert.equal(state.journal.length, expected, mode);
    // On Sunday nothing is published, even on automatic with new figures.
    state.pointProd = day({ lastDataAt: at('2026-11-15T09:20:00Z') });
    await pointProd.afterRun(3, at('2026-11-15T10:00:00Z'));
    assert.equal(notices.length, expected, `${mode} on Sunday`);
  }
});

test('a chosen time that cannot publish is journaled once, and a failure is retried every minute', async () => {
  const activity = { id: 3, slug: 'inbound-energy', name: 'Inbound Energy', definition: 'energy', active: true, publishMode: PublishMode.SCHEDULED, publishTimes: ['16:20'] };
  const config = { timeZone: TZ, webUrl: 'https://example.test' } as AppConfig;

  // Nothing received today: one "non publié" line, not one per minute.
  const empty = fakeDb(activity, null);
  const pointProd = new PointProdService(empty.db, new ActivitiesService(empty.db), { notify: async () => {} } as unknown as MailService, config);
  pointProd.today = () => '2026-11-11';
  const scheduler = new PublishSchedulerService(empty.db, pointProd, config);
  assert.deepEqual(await scheduler.tick(at('2026-11-11T15:20:10Z')), []);
  assert.deepEqual(await scheduler.tick(at('2026-11-11T15:21:10Z')), []);
  assert.equal(empty.state.journal.length, 1);
  assert.match(empty.state.journal[0].summary, /non publié \(heure programmée 16:20\) : aucune donnée/);

  // The database fails once while reading the figures: journaled once, published at the next minute.
  const flaky = fakeDb(activity, day({ status: PointProdStatus.PUBLISHED, publishedAt: at('2026-11-11T15:15:54Z'), lastDataAt: at('2026-11-11T12:05:00Z') }));
  let calls = 0;
  (flaky.db as any).sale.findMany = async () => { if (calls++ === 0) throw new Error('connection lost'); return []; };
  const service = new PointProdService(flaky.db, new ActivitiesService(flaky.db), { notify: async () => {} } as unknown as MailService, config);
  service.today = () => '2026-11-11';
  const retrying = new PublishSchedulerService(flaky.db, service, config);
  assert.deepEqual(await retrying.tick(at('2026-11-11T15:20:10Z')), []);
  assert.deepEqual(await retrying.tick(at('2026-11-11T15:21:10Z')), ['inbound-energy']);
  assert.deepEqual(flaky.state.journal.map((j) => j.outcome), ['error', 'ok']);
  assert.match(flaky.state.journal[1].summary, /publié automatiquement \(heure programmée 16:20\)/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Role, RunStatus } from '@prisma/client';
import { ActivitiesService } from '../activities/activities.service';
import { AppConfig } from '../config/app-config';
import { IngestService } from '../ingest/ingest.service';
import { RobotWatchdogService } from '../ingest/robot-watchdog.service';
import { PointProdService } from '../point-prod/point-prod.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailService, Notification } from './mail.service';

const config = { timeZone: 'Africa/Tunis', webUrl: 'https://example.test' } as AppConfig;
const activity = { id: 2, slug: 'conquest-energy', name: 'Energy', definition: 'energy', active: true, publicEnabled: false, testMode: true };
const startedAt = new Date('2026-11-06T10:00:00Z');

test('success, partial and failed robot results carry activity context and scoped history links', async () => {
  const notices: Notification[] = [];
  const mail = { notify: async (notice: Notification) => { notices.push(notice); } } as MailService;
  const service = new IngestService({} as PrismaService, {} as PointProdService, mail, config, {} as any, {} as any, {} as any);
  for (const status of [RunStatus.SUCCESS, RunStatus.PARTIAL, RunStatus.FAILED]) {
    await (service as any).notifyRun(activity, { id: 12, startedAt, finishedAt: startedAt, host: 'test' }, status, null, [], null);
  }
  assert.deepEqual(notices.map(n => (n as any).activitySlug), ['conquest-energy', 'conquest-energy', 'conquest-energy']);
  assert.deepEqual(notices.map(n => n.event), ['runSucceeded', 'runPartial', 'runFailed']);
  assert.ok(notices.every(n => n.link === 'https://example.test/runs?activity=conquest-energy'));
});

test('watchdog silence incidents carry the affected activity and scoped history link', async () => {
  const notices: Notification[] = [];
  const db = {
    ingestionRun: { findMany: async () => [] },
    activity: { findMany: async () => [{ ...activity, runs: [{ id: 12, startedAt, host: 'test' }] }] },
  } as unknown as PrismaService;
  const service = new RobotWatchdogService(db, {} as IngestService, { notify: async n => { notices.push(n); } } as MailService, config);
  await service.check(new Date('2026-11-06T14:00:00Z'));
  assert.equal(notices.length, 1);
  assert.equal((notices[0] as any).activitySlug, 'conquest-energy');
  assert.equal(notices[0].event, 'robotIncident');
  assert.equal(notices[0].link, 'https://example.test/runs?activity=conquest-energy');
});

test('publication emails carry the published activity context', async () => {
  const notices: Notification[] = [];
  const db = {
    activity: { findUnique: async () => activity },
    pointProd: { upsert: async () => ({}), findUnique: async () => null },
    ingestionRun: { findFirst: async () => null },
    agent: { findMany: async () => [] }, sale: { findMany: async () => [] }, leadStat: { findMany: async () => [] },
    agentCorrection: { findMany: async () => [] }, dayKpi: { findMany: async () => [] }, kpiOverride: { findMany: async () => [] },
  } as unknown as PrismaService;
  const service = new PointProdService(db, new ActivitiesService(db), { notify: async n => { notices.push(n); } } as MailService, config);
  await service.publish(activity.slug, '2026-11-01', { id: 1, role: Role.ADMIN, teamIds: [], activityAccess: [] } as any);
  assert.equal(notices.length, 1);
  assert.equal((notices[0] as any).activitySlug, 'conquest-energy');
  assert.equal(notices[0].event, 'published');
});

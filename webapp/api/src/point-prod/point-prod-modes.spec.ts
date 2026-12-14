import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { ActivitiesService } from '../activities/activities.service';
import { SessionUser } from '../auth/auth.decorators';
import { AppConfig } from '../config/app-config';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { PointProdService, teamBreakdown } from './point-prod.service';
import { telco } from '../activities/definitions/telco';

const day = '2026-11-04';
const date = new Date(`${day}T00:00:00Z`);
const person = (role: Role, matricule = 'EMP-OTHER'): SessionUser => ({
  id: 4, matricule, name: 'Reader', email: 'reader@example.test', role, mustChangePassword: false, teamIds: [],
  activityAccess: [{ activityId: 1, canCorrect: false, canPublish: false, canEditAgents: false, canManageTeams: false, canViewSales: false, canManageSales: false }],
});

function fixture() {
  const activity = { id: 1, slug: 'telco', name: 'Telco', definition: 'telco', active: true, publicEnabled: true, testMode: false };
  const snapshot = {
    columns: [],
    rows: [{ agentId: 1, name: 'Agent', matricule: 'EMP-1', email: null, teamId: 1, teamName: 'Team', lead: 3, vente: 1, client: 1, cyber: 0, tr: 1 / 3 }],
    totals: { lead: 3, vente: 1, client: 1, cyber: 0, tr: 1 / 3 },
    generatedAt: date.toISOString(), kpis: [{ key: 'TR_GRAFANA', value: 0.04, capturedAt: date.toISOString() }],
  };
  let published = { activityId: 1, date, status: 'PUBLISHED', snapshot, publishedAt: date, publishedBy: { name: 'Admin' } };
  const writes: any[] = [];
  const notifications: any[] = [];
  let source = [{ agentEloquant: 'agent_a' as string | null, answered: 8, clientRaw: 2 }];
  let liveKpis = [{ key: 'TR_GRAFANA', value: 0.09 as number | null, capturedAt: date }];
  const db = {
    activity: { findUnique: async () => activity },
    pointProd: {
      findUnique: async () => published, findMany: async () => [published],
      upsert: async (args: any) => {
        writes.push(args);
        published = { ...published, ...args.update };
        return published;
      },
    },
    ingestionRun: { findFirst: async () => null },
    agent: { findMany: async () => [{ id: 1, fullName: 'Agent', matricule: 'EMP-1', email: null, agentEloquant: 'agent_a', teamId: 1, team: { name: 'Team' } }] },
    debordementData: {
      findMany: async () => source.map((row, i) => ({ ...row, sourceAgentEloquant: row.agentEloquant ?? `unmapped_${i}` })),
      aggregate: async () => ({ _count: source.length, _sum: { answered: source.reduce((n, r) => n + r.answered, 0), clientRaw: source.reduce((n, r) => n + r.clientRaw, 0) }, _max: { importedAt: source.length ? date : null } }),
    },
    sale: { findMany: async () => [1, 2, 3, 4].map((n) => ({ agentId: 1, externalId: `SALE-${n}`, opportunityName: 'Box', phone: `060000000${n}`, isCyber: false })) },
    leadStat: { findMany: async () => [{ agentId: 1, leads: 10 }] },
    agentCorrection: { findMany: async () => [] },
    dayKpi: { findMany: async () => liveKpis },
    kpiOverride: { findMany: async () => [] },
  } as unknown as PrismaService;
  const mail = { notify: async (notification: any) => { notifications.push(notification); } } as unknown as MailService;
  const service = new PointProdService(db, new ActivitiesService(db), mail, { timeZone: 'Africa/Tunis', webUrl: 'https://example.test' } as AppConfig);
  // The optional request mode is the public boundary this change introduces.
  const view = service.view.bind(service) as (slug: string, day: string, user: SessionUser, mode?: string) => ReturnType<PointProdService['view']>;
  const history = service.history.bind(service) as (slug: string, from: string, to: string, user: SessionUser, mode?: string) => ReturnType<PointProdService['history']>;
  service.today = () => day;
  return { view, history, publish: service.publish.bind(service), publicView: service.publicView.bind(service), writes, notifications,
    setSource: (next: typeof source) => { source = next; },
    setKpis: (next: typeof liveKpis) => { liveKpis = next; } };
}

test('QoS flows from day KPIs to draft, frozen publications, every reader, public and email', async () => {
  const f = fixture();
  const admin = person(Role.ADMIN);
  const qosOf = (view: Awaited<ReturnType<typeof f.view>>) => view.kpis.find(k => k.key === 'QOS_GRAFANA');
  assert.equal(qosOf(await f.view('telco', day, admin))?.value, null);
  for (const [value, level, formatted] of [[0.48, 'bad', '48 %'], [0.86, 'warn', '86 %'], [0.91, 'good', '91 %'], [0, 'bad', '0 %'], [null, null, 'No data']] as const) {
    f.setKpis([{ key: 'QOS_GRAFANA', value, capturedAt: date }]);
    const draft = await f.view('telco', day, admin);
    assert.equal(qosOf(draft)?.value, value);
    assert.equal(qosOf(draft)?.level, level);
    await f.publish('telco', day, admin);
    f.setKpis([{ key: 'QOS_GRAFANA', value: 1, capturedAt: date }]);
    for (const role of [Role.ADMIN, Role.OWNER, Role.SUPERADMIN, Role.RESPONSABLE]) {
      const published = await f.view('telco', day, person(role), 'published');
      assert.equal(qosOf(published)?.value, value);
      assert.equal(qosOf(published)?.level, level);
    }
    const publishedPublic = await f.publicView('telco');
    assert.equal(publishedPublic.kpis.find(k => k.key === 'QOS_GRAFANA')?.value, value);
    assert.equal(publishedPublic.kpis.find(k => k.key === 'QOS_GRAFANA')?.level, level);
    assert.deepEqual(f.notifications.at(-1).kpis.find((k: any) => k.label === 'QoS'), { label: 'QoS', value: formatted, level });
  }
});

test('Débordement is integrated for every published reader, public page and publication email, and remains frozen until republished', async () => {
  const f = fixture();
  f.setSource([{ agentEloquant: 'agent_a', answered: 8, clientRaw: 2 }, { agentEloquant: null, answered: 4, clientRaw: 1 }]);
  const admin = person(Role.ADMIN);
  const draft = await f.view('telco', day, admin);
  assert.deepEqual(draft.columns.slice(-2).map(c => c.label), ['lead_debordement', 'TR Débordement']);
  assert.equal(draft.rows[0].answeredDebordement, 8);
  assert.equal(draft.rows[0].trDebordement, 0.25);
  assert.equal(draft.totals.answeredDebordement, 12);
  assert.equal(draft.kpis.find(k => k.key === 'TR_DEBORDEMENT')?.value, 0.25);
  await f.publish('telco', day, admin);
  f.setSource([{ agentEloquant: 'agent_a', answered: 20, clientRaw: 1 }]);
  for (const role of [Role.ADMIN, Role.OWNER, Role.SUPERADMIN, Role.RESPONSABLE]) {
    const published = await f.view('telco', day, person(role), 'published');
    assert.equal(published.rows[0].answeredDebordement, 8);
    assert.equal(published.rows[0].trDebordement, 0.25);
    assert.equal(published.kpis.find(k => k.key === 'TR_DEBORDEMENT')?.value, 0.25);
  }
  const publicView = await f.publicView('telco');
  assert.equal(publicView.rows[0].answeredDebordement, 8);
  assert.equal(publicView.kpis.find(k => k.key === 'TR_DEBORDEMENT')?.value, 0.25);
  assert.ok(!('email' in publicView.rows[0]) && !('matricule' in publicView.rows[0]) && !('agentEloquant' in publicView.rows[0]));
  const email = f.notifications[0];
  assert.deepEqual(email.lists[0].table.columns.slice(-2), ['lead_debordement', 'TR Débordement']);
  assert.deepEqual(email.lists[0].table.rows[0].slice(-2), ['8', '25,0 %']);
  assert.equal(email.kpis.find((k: any) => k.label === 'TR_debordement')?.value, '25,0 %');
  assert.deepEqual(draft.kpis.map(k => [k.source, k.decimals]), [['Grafana', 0], ['Grafana', 0], ['Débordement', 1]]);
  assert.equal(draft.activity.testMode, false);
  await f.publish('telco', day, admin);
  assert.equal((await f.publicView('telco')).rows[0].answeredDebordement, 20);
});

test('Débordement team totals use raw client sums and answered sums, including safe zero and empty values', () => {
  const base = { agentId: 1, name: 'A', matricule: null, email: null, teamId: 1, teamName: 'Team', lead: 0, vente: 0, client: 0, cyber: 0, tr: null };
  const totals = teamBreakdown(telco, [
    { ...base, answeredDebordement: 2, clientRawDebordement: 1, trDebordement: 0.5 },
    { ...base, agentId: 2, answeredDebordement: 8, clientRawDebordement: 1, trDebordement: 0.125 },
  ])[0].totals;
  assert.equal(totals.answeredDebordement, 10);
  assert.equal(totals.trDebordement, 0.2);
  assert.equal(teamBreakdown(telco, [{ ...base, answeredDebordement: 0, clientRawDebordement: 0, trDebordement: null }])[0].totals.trDebordement, null);
});

// Owner capabilities come from the role, not from a named account.
test('an owner can publish and republish a live snapshot and remains on the draft view afterward', async () => {
  const { view, publish, writes, notifications } = fixture();
  const owner = person(Role.OWNER);
  for (let publication = 1; publication <= 2; publication++) {
    const result = await publish('telco', day, owner);
    assert.equal(result.mode, 'live');
    assert.equal(result.meta.status, 'PUBLISHED');
    assert.equal(result.meta.changedSincePublish, false);
    assert.equal(writes.length, publication);
    assert.deepEqual(writes.at(-1).where, { activityId_date: { activityId: 1, date } });
    assert.equal(writes.at(-1).update.publishedById, owner.id);
    assert.equal(writes.at(-1).update.snapshot.corrections, undefined);
    const published = await view('telco', day, owner, 'published');
    assert.equal(published.totals.vente, 4);
    assert.equal(published.kpis[0].value, 0.09);
    assert.equal(notifications.length, publication);
    assert.equal(notifications.at(-1).event, 'published');
  }
});

test('IT publishes like an admin', async () => {
  const { publish, writes, notifications } = fixture();
  const it = person(Role.SUPERADMIN);
  const result = await publish('telco', day, it);
  assert.equal(result.meta.status, 'PUBLISHED');
  assert.equal(writes.at(-1).update.publishedById, it.id);
  assert.equal(notifications.at(-1).event, 'published');
});

test('other readers cannot publish, write snapshots or send publication notifications', async () => {
  for (const user of [person(Role.RESPONSABLE)]) {
    const { publish, writes, notifications } = fixture();
    await assert.rejects(publish('telco', day, user), ForbiddenException);
    assert.equal(writes.length, 0);
    assert.equal(notifications.length, 0);
  }
});

test('an owner can explicitly read draft figures and draft history without changing the default published view', async () => {
  const { view, history } = fixture();
  const owner = person(Role.OWNER);
  const draft = await view('telco', day, owner, 'live');
  assert.equal(draft.mode, 'live');
  assert.equal(draft.totals.vente, 4);
  assert.equal(draft.kpis[0].value, 0.09);
  assert.equal((await history('telco', day, day, owner, 'live'))[0].totals?.vente, 4);
  assert.equal((await view('telco', day, owner)).mode, 'published');
});

test('explicit published pages and history use frozen figures even for an admin', async () => {
  const { view, history } = fixture();
  const admin = person(Role.ADMIN);
  const published = await view('telco', day, admin, 'published');
  assert.equal(published.mode, 'published');
  assert.equal(published.totals.vente, 1);
  assert.equal(published.kpis[0].value, 0.04);
  assert.equal(published.corrections, undefined);
  assert.equal((await history('telco', day, day, admin, 'published'))[0].totals?.vente, 1);
  assert.equal((await view('telco', day, admin)).mode, 'live');
});

test('readers without draft rights cannot request live data or live history', async () => {
  for (const role of [Role.RESPONSABLE]) {
    const { view, history } = fixture();
    await assert.rejects(view('telco', day, person(role), 'live'), ForbiddenException);
    await assert.rejects(history('telco', day, day, person(role), 'live'), ForbiddenException);
  }
});

test('unknown modes are rejected instead of silently selecting a different view', async () => {
  const { view, history } = fixture();
  await assert.rejects(view('telco', day, person(Role.ADMIN), 'typo'), BadRequestException);
  await assert.rejects(history('telco', day, day, person(Role.ADMIN), 'typo'), BadRequestException);
});

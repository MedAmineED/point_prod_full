import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppConfig } from '../config/app-config';
import { NotificationEvent, RECIPIENT_COLUMN } from '../config/notifications';
import { PrismaService } from '../prisma/prisma.service';
import { MailService, Notification } from './mail.service';

function fixture() {
  const records = [
    { email: 'all@example.test', activitySlugs: null },
    { email: 'telco@example.test', activitySlugs: ['telco'] },
    { email: 'energy@example.test', activitySlugs: ['conquest-energy'] },
    { email: 'none@example.test', activitySlugs: [] },
    { email: 'malformed@example.test', activitySlugs: ['telco', 8] },
    { email: 'object@example.test', activitySlugs: { telco: true } },
    { email: 'string@example.test', activitySlugs: 'telco' },
    { email: 'oversized@example.test', activitySlugs: Array(101).fill('telco') },
    { email: 'long-slug@example.test', activitySlugs: ['telco', 'x'.repeat(101)] },
    { email: 'disabled@example.test', activitySlugs: null, onSuccess: false, onPartial: false, onFailure: false, onPointProd: false },
  ].map(r => ({ onSuccess: true, onPartial: true, onFailure: true, onPointProd: true, ...r }));
  const prisma = { notificationRecipient: { findMany: async ({ where, select }: any) => records
    .filter(r => Object.entries(where).every(([key, value]) => r[key as keyof typeof r] === value))
    .map(r => Object.fromEntries(Object.keys(select).map(key => [key, r[key as keyof typeof r]]))) } } as unknown as PrismaService;
  const mail = new MailService({ smtp: { host: '', from: 'test@example.test' }, timeZone: 'Africa/Tunis' } as AppConfig, prisma);
  const sent: { to: string[] }[] = [];
  // Replace only the external SMTP boundary: no test can send a real email.
  (mail as any).transport = { sendMail: async (message: { to: string[] }) => { sent.push(message); } };
  const notify = (event: NotificationEvent, activitySlug?: string) => mail.notify({ event, activitySlug, subject: 'Result', title: 'Result', tone: 'info', facts: [] } as Notification);
  return { notify, sent, records };
}

for (const event of Object.keys(RECIPIENT_COLUMN) as NotificationEvent[]) {
  test(`${event} goes only to all-activity and matching recipients, respecting its event switch`, async () => {
    const f = fixture();
    await f.notify(event, 'telco');
    assert.deepEqual(f.sent.map(message => message.to), [['all@example.test', 'telco@example.test']]);
    await f.notify(event, 'conquest-energy');
    assert.deepEqual(f.sent.at(-1)?.to, ['all@example.test', 'energy@example.test']);
  });
}

test('all-activity recipients include future activities without changing stored scopes', async () => {
  const f = fixture();
  await f.notify('published', 'a-new-activity');
  assert.deepEqual(f.sent.map(message => message.to), [['all@example.test']]);
});

test('missing activity context never reaches selected-activity recipients', async () => {
  const f = fixture();
  await f.notify('runFailed');
  assert.deepEqual(f.sent.map(message => message.to), [['all@example.test']]);
});

test('no matching scope means no SMTP call', async () => {
  const f = fixture();
  f.records.splice(0, 1);
  await f.notify('robotIncident', 'unknown-activity');
  assert.deepEqual(f.sent, []);
});

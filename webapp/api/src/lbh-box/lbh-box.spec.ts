import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ExecutionContext } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { verifyPassword } from '../common/password';
import type { AuditDetail, AuditRequest, AuditService } from '../audit/audit.service';
import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../prisma/prisma.service';
import { KIT_BASE_PATH, KitError, KitErrorCode, ReplayGuard, signRequest, StandardUser } from './lbh-box-kit';
import { LbhBoxProvisioningController, LbhBoxSsoController } from './lbh-box.controller';
import { LbhBoxConfig } from './lbh-box.config';
import { LbhBoxSignatureGuard } from './lbh-box.guard';
import { LbhBoxService, NO_PASSWORD_HASH } from './lbh-box.service';

type Row = Record<string, unknown>;
const defined = (data: Row) => Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));

/** The few Prisma calls the service makes, on two in-memory tables. */
function fakePrisma() {
  const employees = new Map<string, Row>();
  const users = new Map<string, Row>();
  const emailTaken = (email: unknown, matricule: unknown) => [...users.values()].some((u) => u.email === email && u.matricule !== matricule);
  const duplicate = () => new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' });
  const userBy = (where: Row) => (where.matricule ? users.get(String(where.matricule)) : [...users.values()].find((u) => u.id === where.id));
  const db = {
    employee: {
      findUnique: async ({ where }: { where: Row }) => employees.get(String(where.matricule)) ?? null,
      findMany: async () => [...employees.values()],
      upsert: async ({ where, create, update }: { where: Row; create: Row; update: Row }) => {
        const key = String(where.matricule);
        const row = employees.has(key) ? { ...employees.get(key), ...defined(update) } : { workName: null, email: null, jobTitle: null, activity: null, ...defined(create) };
        employees.set(key, row);
        return row;
      },
    },
    user: {
      findUnique: async ({ where }: { where: Row }) => userBy(where) ?? null,
      findMany: async () => [...users.values()],
      create: async ({ data }: { data: Row }) => {
        if (users.has(String(data.matricule)) || emailTaken(data.email, data.matricule)) throw duplicate();
        const row = { id: users.size + 1, ...data };
        users.set(String(data.matricule), row);
        return row;
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = { ...userBy(where)!, ...defined(data) };
        if (emailTaken(row.email, row.matricule)) throw duplicate();
        users.set(String(row.matricule), row);
        return row;
      },
    },
    $transaction: async <T>(work: (tx: unknown) => Promise<T>) => work(db),
  };
  return { db, employees, users };
}

const lbhBox = { appKey: 'point-prod', secret: 's'.repeat(40), publicKey: 'pem', webUrl: 'http://web.test', configured: true };
const config = lbhBox as LbhBoxConfig;

function setup(journalWorks = true) {
  const fake = fakePrisma();
  const journal: { request: AuditRequest; detail: AuditDetail }[] = [];
  const audit = {
    write: async (request: AuditRequest, details: AuditDetail[]) => {
      if (!journalWorks) throw new Error('journal down');
      journal.push({ request, detail: details[0] });
    },
  } as unknown as AuditService;
  return { ...fake, journal, service: new LbhBoxService(fake.db as unknown as PrismaService, config, audit) };
}

const person = (over: Partial<StandardUser> = {}): StandardUser => ({
  matricule: 'EMP-10215', firstName: 'Sara', lastName: 'Ben Ali', email: 'sara.benali@example.com', phone: null, jobTitle: 'Responsable plateau',
  category: 'MANAGER', activity: { code: 'telco', name: 'Telco' }, hiredAt: '2026-01-12', active: true, appRole: null, ...over,
});

const refusedWith = (code: KitErrorCode) => (err: unknown) => err instanceof KitError && err.code === code;

test('meta lists the four sign-in roles and no default', () => {
  const { roles, app, capabilities } = setup().service.meta();
  assert.deepEqual(roles.map((r) => r.key).sort(), Object.values(Role).sort());
  assert.ok(roles.every((r) => r.canSignIn === true && r.isDefault === undefined));
  assert.equal(app, lbhBox.appKey);
  assert.deepEqual(capabilities, { provisioning: true, sso: true });
});

test('without a role a person only enters the staff directory, and the same PUT twice gives the same state', async () => {
  const { service, employees, users } = setup();
  const first = await service.upsert('EMP-10215', person());
  const second = await service.upsert('emp-10215', person());
  assert.deepEqual(first, { matricule: 'EMP-10215', appUserId: 'EMP-10215', active: true, appRole: null, canSignIn: false, created: true });
  assert.deepEqual(second, { ...first, created: false });
  assert.equal(users.size, 0);
  assert.deepEqual(employees.get('EMP-10215'), { matricule: 'EMP-10215', fullName: 'Sara Ben Ali', workName: null, email: 'sara.benali@example.com', jobTitle: 'Responsable plateau', activity: 'Telco' });
  assert.deepEqual(await service.list(), [{ matricule: 'EMP-10215', appUserId: 'EMP-10215', active: true, appRole: null, canSignIn: false }]);
});

test('a role opens an account that no password can open', async () => {
  const { service, users } = setup();
  const first = await service.upsert('EMP-10215', person({ appRole: 'RESPONSABLE' }));
  const second = await service.upsert('EMP-10215', person({ appRole: 'RESPONSABLE' }));
  assert.deepEqual(first, { matricule: 'EMP-10215', appUserId: '1', active: true, appRole: 'RESPONSABLE', canSignIn: true, created: true });
  assert.deepEqual(second, { ...first, created: false });
  const user = users.get('EMP-10215')!;
  assert.equal(user.passwordHash, NO_PASSWORD_HASH);
  assert.equal(user.mustChangePassword, false);
  assert.equal(await verifyPassword('', NO_PASSWORD_HASH), false);
  assert.equal(await verifyPassword(NO_PASSWORD_HASH, NO_PASSWORD_HASH), false);
  assert.deepEqual(await service.find('emp-10215'), { matricule: 'EMP-10215', appUserId: '1', active: true, appRole: 'RESPONSABLE', canSignIn: true });
});

test('an update keeps the role, the password and the work name unless the portal says otherwise', async () => {
  const { service, users, employees } = setup();
  employees.set('EMP-10215', { matricule: 'EMP-10215', fullName: 'Old', workName: 'Sara B.', email: 'old@example.com', jobTitle: 'Old title', activity: 'Energie' });
  users.set('EMP-10215', { id: 7, matricule: 'EMP-10215', name: 'Old', email: 'old@example.com', role: Role.ADMIN, active: true, passwordHash: 'scrypt$a$b', mustChangePassword: true });

  const state = await service.upsert('EMP-10215', person({ email: null, jobTitle: null, activity: null, active: false }));
  assert.deepEqual(state, { matricule: 'EMP-10215', appUserId: '7', active: false, appRole: 'ADMIN', canSignIn: false, created: false });
  assert.deepEqual(users.get('EMP-10215'), { id: 7, matricule: 'EMP-10215', name: 'Sara B.', email: 'old@example.com', role: Role.ADMIN, active: false, passwordHash: 'scrypt$a$b', mustChangePassword: true });
  assert.deepEqual(employees.get('EMP-10215'), { matricule: 'EMP-10215', fullName: 'Sara Ben Ali', workName: 'Sara B.', email: 'old@example.com', jobTitle: 'Old title', activity: 'Energie' });

  assert.equal((await service.upsert('EMP-10215', person({ appRole: 'OWNER' }))).appRole, 'OWNER');
});

test('payloads the application cannot honour are refused and change nothing', async () => {
  const { service, users, employees } = setup();
  await assert.rejects(service.upsert('EMP-10215', person({ appRole: 'AGENT' })), refusedWith('INVALID_PAYLOAD'));
  await assert.rejects(service.upsert('EMP-99999', person()), refusedWith('INVALID_PAYLOAD'));
  await assert.rejects(service.setActive('EMP-10215', 'no'), refusedWith('INVALID_PAYLOAD'));
  assert.equal(employees.size + users.size, 0);
  await assert.rejects(service.upsert('EMP-10215', person({ appRole: 'ADMIN', email: null })), refusedWith('INVALID_PAYLOAD'));
  await service.upsert('EMP-10215', person({ appRole: 'ADMIN' }));
  await assert.rejects(service.upsert('EMP-10216', person({ matricule: 'EMP-10216', appRole: 'ADMIN' })), refusedWith('CONFLICT'));
  assert.equal(users.size, 1);
});

test('disabling keeps the account and closes single sign-on', async () => {
  const { service, users } = setup();
  await assert.rejects(service.setActive('EMP-10215', false), refusedWith('NOT_FOUND'));
  await assert.rejects(service.find('EMP-10215'), refusedWith('NOT_FOUND'));
  await assert.rejects(service.accountFor('EMP-10215'), refusedWith('USER_UNKNOWN'));

  await service.upsert('EMP-10215', person({ appRole: 'RESPONSABLE' }));
  assert.equal((await service.accountFor('EMP-10215')).matricule, 'EMP-10215');
  assert.deepEqual(await service.setActive('EMP-10215', false), { matricule: 'EMP-10215', appUserId: '1', active: false, appRole: 'RESPONSABLE', canSignIn: false });
  await assert.rejects(service.accountFor('EMP-10215'), refusedWith('USER_INACTIVE'));
  assert.equal(users.size, 1);
  assert.equal((await service.setActive('EMP-10215', true)).canSignIn, true);
});

test('a directory entry has no status to change and cannot sign in', async () => {
  const { service } = setup();
  await service.upsert('EMP-10215', person());
  assert.deepEqual(await service.setActive('EMP-10215', false), { matricule: 'EMP-10215', appUserId: 'EMP-10215', active: true, appRole: null, canSignIn: false });
  await assert.rejects(service.accountFor('EMP-10215'), refusedWith('USER_UNKNOWN'));
});

test('the routes are mounted on the path the contract fixes', () => {
  for (const controller of [LbhBoxProvisioningController, LbhBoxSsoController]) assert.equal(Reflect.getMetadata('path', controller), KIT_BASE_PATH);
});

const contextOf = (request: object) => ({ switchToHttp: () => ({ getRequest: () => request }) }) as unknown as ExecutionContext;

test('the signature guard accepts the portal once, on the path as sent, and nobody else', () => {
  const guard = new LbhBoxSignatureGuard(config, new ReplayGuard());
  const path = '/api/lbh-box/v1/users/EMP-10215';
  const body = person();

  const put = { method: 'PUT', originalUrl: path, body, headers: signRequest({ method: 'PUT', path, body }, lbhBox.appKey, lbhBox.secret) };
  assert.equal(guard.canActivate(contextOf(put)), true);
  assert.throws(() => guard.canActivate(contextOf(put)), refusedWith('REPLAYED'));

  // A GET is signed without body, whatever the body parser left on the request.
  const get = { method: 'GET', originalUrl: `${path}?x=1`, body: {}, headers: signRequest({ method: 'GET', path: `${path}?x=1` }, lbhBox.appKey, lbhBox.secret) };
  assert.equal(guard.canActivate(contextOf(get)), true);

  const sign = (secret = lbhBox.secret, key = lbhBox.appKey) => signRequest({ method: 'PUT', path, body }, key, secret);
  assert.throws(() => guard.canActivate(contextOf({ ...put, headers: sign(), body: { ...body, appRole: 'ADMIN' } })), refusedWith('BAD_SIGNATURE'));
  assert.throws(() => guard.canActivate(contextOf({ ...put, headers: sign(), originalUrl: '/api/lbh-box/v1/users/EMP-1' })), refusedWith('BAD_SIGNATURE'));
  assert.throws(() => guard.canActivate(contextOf({ ...put, headers: sign('x'.repeat(40)) })), refusedWith('BAD_SIGNATURE'));
  assert.throws(() => guard.canActivate(contextOf({ ...put, headers: sign(lbhBox.secret, 'other-app') })), refusedWith('UNKNOWN_KEY'));
  assert.throws(() => guard.canActivate(contextOf({ ...put, headers: {} })), refusedWith('UNKNOWN_KEY'));
});

test('without its settings the integration refuses everything', () => {
  for (const missing of ['secret', 'publicKey', 'appKey'] as const) {
    const off = { ...lbhBox, [missing]: '', configured: false } as LbhBoxConfig;
    const path = '/api/lbh-box/v1/meta';
    const request = { method: 'GET', originalUrl: path, headers: signRequest({ method: 'GET', path }, off.appKey, off.secret) };
    assert.throws(() => new LbhBoxSignatureGuard(off, new ReplayGuard()).canActivate(contextOf(request)), refusedWith('UNKNOWN_KEY'));
  }
});

test('the settings come from the environment, and the integration is off until the three identifying ones are set', () => {
  const names = ['LBHBOX_APP_KEY', 'LBHBOX_SECRET', 'LBHBOX_PUBLIC_KEY', 'LBHBOX_WEB_URL'] as const;
  const saved = names.map((name) => process.env[name]);
  const app = { webUrl: 'https://app.test' } as AppConfig;
  try {
    for (const name of names) delete process.env[name];
    const off = new LbhBoxConfig(app);
    assert.equal(off.configured, false);
    assert.equal(off.webUrl, 'https://app.test');

    process.env.LBHBOX_APP_KEY = 'point-prod';
    process.env.LBHBOX_SECRET = 's'.repeat(40);
    assert.equal(new LbhBoxConfig(app).configured, false);
    process.env.LBHBOX_PUBLIC_KEY = '-----BEGIN PUBLIC KEY-----\\nabc\\n-----END PUBLIC KEY-----';
    process.env.LBHBOX_WEB_URL = 'https://other.test//';
    const on = new LbhBoxConfig(app);
    assert.equal(on.configured, true);
    assert.equal(on.publicKey, '-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----');
    assert.equal(on.webUrl, 'https://other.test');
  } finally {
    names.forEach((name, i) => (saved[i] === undefined ? delete process.env[name] : (process.env[name] = saved[i])));
  }
});

test('the portal\'s changes are journaled under its name, without the password value, and a journal failure fails nothing', async () => {
  const { service, journal } = setup();
  await service.upsert('EMP-10215', person());
  await service.upsert('EMP-10215', person({ appRole: 'RESPONSABLE' }));
  await service.upsert('EMP-10215', person({ appRole: 'ADMIN' }));
  await service.setActive('EMP-10215', false);
  assert.deepEqual(journal.map((j) => [j.request.method, j.request.path, j.detail.action, j.detail.target]), [
    ['PUT', '/api/lbh-box/v1/users/EMP-10215', 'lbh-box.upsert', 'employee:EMP-10215'],
    ['PUT', '/api/lbh-box/v1/users/EMP-10215', 'lbh-box.upsert', 'user:1'],
    ['PUT', '/api/lbh-box/v1/users/EMP-10215', 'lbh-box.upsert', 'user:1'],
    ['PATCH', '/api/lbh-box/v1/users/EMP-10215/status', 'lbh-box.status', 'user:1'],
  ]);
  assert.ok(journal.every((j) => j.request.user.id === null && j.request.user.name === 'LBH-BOX' && j.request.outcome === 'ok'));
  assert.deepEqual(journal[2].detail.before, { nom: 'Sara Ben Ali', email: 'sara.benali@example.com', rôle: 'RESPONSABLE', actif: true });
  assert.deepEqual(journal[2].detail.after, { nom: 'Sara Ben Ali', email: 'sara.benali@example.com', rôle: 'ADMIN', actif: true });
  assert.ok(!JSON.stringify(journal).includes(NO_PASSWORD_HASH));

  const broken = setup(false);
  assert.equal((await broken.service.upsert('EMP-10215', person({ appRole: 'ADMIN' }))).created, true);
  assert.equal((await broken.service.setActive('EMP-10215', false)).active, false);
});

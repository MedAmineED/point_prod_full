import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { checkReports, siteSessions } from '../src/sessions.js';

// A fake extractor session module: records what happens in globalThis.__sessionEvents and behaves as
// globalThis.__sessionBehaviour[<workspace>] says (failOpen, openDelayMs, hangFirstExtract, failExtract).
const FAKE_SESSION = (workspace) => `
const WS = ${JSON.stringify(workspace)};
const events = () => globalThis.__sessionEvents;
const behaviour = () => globalThis.__sessionBehaviour?.[WS] ?? {};
export const reportNames = async () => ['r1', 'r2'];
let hung = false; // hangFirstExtract hangs the first extraction of the module, whichever session runs it
export async function openSession() {
  events().push('open:' + WS);
  if (behaviour().failOpen) throw new Error('sign-in refused');
  if (behaviour().openDelayMs) await new Promise((r) => setTimeout(r, behaviour().openDelayMs));
  return {
    site: WS,
    reports: [],
    async extract(name) {
      events().push('extract:' + WS + ':' + name);
      if (behaviour().hangFirstExtract && !hung) { hung = true; await new Promise(() => {}); }
      if (behaviour().failExtract) throw new Error('report ' + name + ' broken');
      return { headers: ['A'], records: [{ A: name }], file: '/out/' + name + '.json' };
    },
    async close() { events().push('close:' + WS); },
  };
}
`;

async function fakeProject(workspaces, behaviour = {}) {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'robot-sessions-'));
  for (const workspace of workspaces) {
    await mkdir(path.join(projectRoot, workspace, 'src'), { recursive: true });
    await writeFile(path.join(projectRoot, workspace, 'src', 'session.js'), FAKE_SESSION(workspace));
  }
  globalThis.__sessionEvents = [];
  globalThis.__sessionBehaviour = behaviour;
  return { projectRoot, events: globalThis.__sessionEvents, cleanup: () => rm(projectRoot, { recursive: true, force: true }) };
}

const extract = (report) => (session) => session.extract(report);

test('one session per site, shared by every activity of the pass, all closed at the end', async () => {
  const { projectRoot, events, cleanup } = await fakeProject(['extractors/sf', 'extractors/grafana']);
  try {
    const sessions = siteSessions({ projectRoot, timeoutMs: 5000 });
    assert.deepEqual((await sessions.use('extractors/sf', extract('r1'))).records, [{ A: 'r1' }]);
    await sessions.use('extractors/grafana', extract('r1'));
    await sessions.use('extractors/sf', extract('r2'));
    await sessions.use('extractors/grafana', extract('r2'));
    assert.deepEqual(sessions.opened(), ['extractors/sf', 'extractors/grafana']);
    await sessions.closeAll();
    assert.deepEqual(sessions.opened(), []);
    assert.deepEqual(events, [
      'open:extractors/sf', 'extract:extractors/sf:r1',
      'open:extractors/grafana', 'extract:extractors/grafana:r1',
      'extract:extractors/sf:r2', 'extract:extractors/grafana:r2',
      'close:extractors/sf', 'close:extractors/grafana',
    ]);
  } finally { await cleanup(); }
});

test('a site whose sign-in failed is not signed in to again in the same pass', async () => {
  const { projectRoot, events, cleanup } = await fakeProject(['extractors/sf'], { 'extractors/sf': { failOpen: true } });
  try {
    const sessions = siteSessions({ projectRoot, timeoutMs: 5000 });
    await assert.rejects(sessions.use('extractors/sf', extract('r1')), /^Error: sign-in refused$/);
    await assert.rejects(sessions.use('extractors/sf', extract('r2')), /extractors\/sf: no session in this pass \(sign-in refused\)/);
    assert.deepEqual(events, ['open:extractors/sf'], 'one sign-in attempt, not two');
    await sessions.closeAll();
  } finally { await cleanup(); }
});

test('a failed extraction is the source\'s error only; the session stays open for the next source', async () => {
  const { projectRoot, events, cleanup } = await fakeProject(['extractors/sf'], { 'extractors/sf': { failExtract: true } });
  try {
    const sessions = siteSessions({ projectRoot, timeoutMs: 5000 });
    await assert.rejects(sessions.use('extractors/sf', extract('r1')), /report r1 broken/);
    await assert.rejects(sessions.use('extractors/sf', extract('r2')), /report r2 broken/);
    assert.deepEqual(sessions.opened(), ['extractors/sf']);
    assert.deepEqual(events, ['open:extractors/sf', 'extract:extractors/sf:r1', 'extract:extractors/sf:r2']);
    await sessions.closeAll();
  } finally { await cleanup(); }
});

test('an extraction over the time limit fails, its session is closed and the next source opens a fresh one', async () => {
  const { projectRoot, events, cleanup } = await fakeProject(['extractors/sf'], { 'extractors/sf': { hangFirstExtract: true } });
  try {
    const sessions = siteSessions({ projectRoot, timeoutMs: 200 });
    await assert.rejects(sessions.use('extractors/sf', extract('r1')), /extractors\/sf: the extraction did not finish within 0\.2s/);
    assert.deepEqual(sessions.opened(), []);
    await sessions.use('extractors/sf', extract('r2'));
    assert.deepEqual(events, ['open:extractors/sf', 'extract:extractors/sf:r1', 'close:extractors/sf', 'open:extractors/sf', 'extract:extractors/sf:r2']);
    await sessions.closeAll();
  } finally { await cleanup(); }
});

test('a sign-in over the time limit fails the source, and the browser that opens late is closed', async () => {
  const { projectRoot, events, cleanup } = await fakeProject(['extractors/sf'], { 'extractors/sf': { openDelayMs: 300 } });
  try {
    const sessions = siteSessions({ projectRoot, timeoutMs: 100 });
    await assert.rejects(sessions.use('extractors/sf', extract('r1')), /extractors\/sf: opening the session did not finish within 0\.1s/);
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(events, ['open:extractors/sf', 'close:extractors/sf']);
    await sessions.closeAll();
  } finally { await cleanup(); }
});

test('the extractor\'s own .env only fills what the robot\'s environment does not set', async () => {
  const { projectRoot, cleanup } = await fakeProject(['extractors/sf']);
  process.env.ROBOT_TEST_SET_BY_ROBOT = 'robot';
  delete process.env.ROBOT_TEST_ONLY_IN_EXTRACTOR;
  try {
    await writeFile(path.join(projectRoot, 'extractors/sf/.env'), 'ROBOT_TEST_SET_BY_ROBOT=extractor\nROBOT_TEST_ONLY_IN_EXTRACTOR=extractor\n');
    const sessions = siteSessions({ projectRoot, timeoutMs: 5000 });
    await sessions.use('extractors/sf', extract('r1'));
    assert.equal(process.env.ROBOT_TEST_SET_BY_ROBOT, 'robot');
    assert.equal(process.env.ROBOT_TEST_ONLY_IN_EXTRACTOR, 'extractor');
    await sessions.closeAll();
  } finally {
    delete process.env.ROBOT_TEST_SET_BY_ROBOT;
    delete process.env.ROBOT_TEST_ONLY_IN_EXTRACTOR;
    await cleanup();
  }
});

test('checkReports refuses a source whose report the extractor does not configure, before anything opens', async () => {
  const { projectRoot, events, cleanup } = await fakeProject(['extractors/sf']);
  try {
    const job = (report) => ({ activity: 'telco', sources: [{ name: 'salesforce', workspace: 'extractors/sf', report }] });
    await checkReports([job('r1'), job('r2')], { projectRoot });
    await assert.rejects(
      checkReports([job('nope')], { projectRoot }),
      /job "telco" source "salesforce": report "nope" is not configured in extractors\/sf \(configured: r1, r2\)/,
    );
    assert.deepEqual(events, [], 'no session was opened');
  } finally { await cleanup(); }
});

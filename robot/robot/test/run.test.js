import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { latestOutput, runAll, runJob } from '../src/run.js';

const SALES_FIELDS = { externalId: 'Id', agentName: 'Agent', opportunityName: 'Name', date: 'Day' };
const KPI_FIELDS = { key: 'KPI', value: 'Value', date: 'Date' };
const telco = {
  activity: 'telco', team: 'ncc-box-conquest',
  sources: [
    { name: 'salesforce', kind: 'sales', workspace: 'extractors/salesforce', report: 'ncc-tunis-daily-sales', fields: SALES_FIELDS },
    { name: 'grafana', kind: 'kpis', workspace: 'extractors/grafana', report: 'conquest-box-tr', fields: KPI_FIELDS },
  ],
};
const energy = { ...telco, activity: 'conquest-energy', team: 'ncc-energy-conquest' };

// Records every API call and every extraction in one list, so the order of a pass can be asserted.
function fakes({ broken = [], failIngest = false, failRuns = false } = {}) {
  const events = [];
  const api = async (method, route, body) => {
    if (route === '/ingest/runs') {
      if (failRuns) throw new Error('API POST /ingest/runs -> HTTP 503');
      events.push(`run:${body.activity}`);
      return { runId: 7 };
    }
    if (route === '/ingest') {
      events.push(`ingest:${body.activity}`);
      if (failIngest) throw new Error('API POST /ingest -> HTTP 500: boom');
      return { runId: body.runId, status: 'SUCCESS', salesInserted: body.sales.length, salesReceived: body.sales.length, leadsReceived: 0, agentsCreated: 0 };
    }
    events.push(`${route.replace(/\d+/, 'N')}`);
    return null;
  };
  api.posted = [];
  const recording = async (method, route, body) => { api.posted.push({ method, route, body }); return api(method, route, body); };
  const sessions = {
    async use(workspace, fn) {
      return fn({
        async extract(report) {
          events.push(`extract:${workspace}:${report}`);
          if (broken.includes(workspace)) throw new Error(`Report "${report}": no report data received`);
          const records = workspace.endsWith('grafana')
            ? [{ KPI: 'TR_GRAFANA', Value: 0.42, Date: '2026-12-14' }]
            : [{ Id: '006A', Agent: 'A B', Name: 'SFR - 1', Day: '14/12/2026' }];
          return { headers: Object.keys(records[0]), records, file: `/p/${workspace}/output/${report}/x.json` };
        },
      });
    },
    async closeAll() { events.push('closeAll'); },
  };
  return { events, api: recording, posted: api.posted, sessions };
}

const ctx = (f, over = {}) => ({ api: f.api, sessions: f.sessions, projectRoot: '/p', skipExtract: false, trigger: 'manual', ...over });

test('a pass extracts and sends each activity before starting the next, then closes the shared sessions', async () => {
  const f = fakes();
  assert.equal(await runAll([telco, energy], ctx(f)), 0);
  assert.deepEqual(f.events, [
    'run:telco', 'extract:extractors/salesforce:ncc-tunis-daily-sales', 'extract:extractors/grafana:conquest-box-tr', 'ingest:telco',
    'run:conquest-energy', 'extract:extractors/salesforce:ncc-tunis-daily-sales', 'extract:extractors/grafana:conquest-box-tr', 'ingest:conquest-energy',
    'closeAll',
  ]);
  const payload = f.posted.find((p) => p.route === '/ingest').body;
  assert.equal(payload.runId, 7);
  assert.deepEqual(payload.sales, [{ externalId: '006A', agentName: 'A B', opportunityName: 'SFR - 1', phone: undefined, recordType: undefined, offer: undefined, provider: undefined, stage: undefined, accountId: undefined, date: '2026-12-14' }]);
  assert.deepEqual(payload.kpis, [{ key: 'TR_GRAFANA', value: 0.42, date: '2026-12-14' }]);
  assert.deepEqual(payload.sources, [{ name: 'salesforce', status: 'success', rows: 1 }, { name: 'grafana', status: 'success', rows: 1 }]);
});

test('a failed source is reported in the payload and the other sources are still sent', async () => {
  const f = fakes({ broken: ['extractors/grafana'] });
  const result = await runJob(telco, ctx(f));
  assert.equal(result.status, 'SUCCESS');
  const payload = f.posted.find((p) => p.route === '/ingest').body;
  assert.deepEqual(payload.sources, [
    { name: 'salesforce', status: 'success', rows: 1 },
    { name: 'grafana', status: 'failed', error: 'Report "conquest-box-tr": no report data received' },
  ]);
  assert.equal(payload.sales.length, 1);
  assert.deepEqual(payload.kpis, []);
});

test('when every source fails the run is closed as failed and the pass goes on with the next activity', async () => {
  const f = fakes({ broken: ['extractors/salesforce', 'extractors/grafana'] });
  assert.equal(await runAll([telco, energy], ctx(f)), 2);
  assert.deepEqual(f.posted.filter((p) => p.route.endsWith('/fail')).map((p) => [p.route, p.body.message]), [
    ['/ingest/runs/7/fail', 'Toutes les sources ont échoué'],
    ['/ingest/runs/7/fail', 'Toutes les sources ont échoué'],
  ]);
  assert.ok(!f.events.some((e) => e.startsWith('ingest:')), 'nothing was sent as data');
  assert.equal(f.events.at(-1), 'closeAll');
});

test('when the API refuses the data the run is closed as failed with the reason', async () => {
  const f = fakes({ failIngest: true });
  await assert.rejects(runJob(telco, ctx(f)), /HTTP 500: boom/);
  const fail = f.posted.find((p) => p.route === '/ingest/runs/7/fail');
  assert.match(fail.body.message, /^Envoi des données impossible : API POST \/ingest -> HTTP 500: boom/);
  assert.equal(fail.body.sources.length, 2);
});

test('an activity that cannot even open its run is counted as failed and the sessions are still closed', async () => {
  const f = fakes({ failRuns: true });
  assert.equal(await runAll([telco], ctx(f)), 1);
  assert.deepEqual(f.events, ['closeAll']);
});

test('--skip-extract sends the newest existing file of each source without touching the sessions', async () => {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'robot-run-'));
  try {
    const dir = path.join(projectRoot, 'extractors/grafana/output/conquest-box-tr');
    await mkdir(dir, { recursive: true });
    const row = (value) => JSON.stringify({ headers: ['KPI', 'Value', 'Date'], records: [{ KPI: 'TR_GRAFANA', Value: value, Date: '2026-12-14' }] });
    await writeFile(path.join(dir, '2026-12-14-09-00.json'), row(0.1));
    await writeFile(path.join(dir, '2026-12-14-10-00.json'), row(0.2));
    await writeFile(path.join(dir, '2026-12-14-10-00.csv'), 'not json');

    const latest = await latestOutput(projectRoot, telco.sources[1]);
    assert.equal(path.basename(latest.file), '2026-12-14-10-00.json');
    await assert.rejects(latestOutput(projectRoot, telco.sources[0]), /no output in/);

    const f = fakes();
    f.sessions.use = async () => { throw new Error('a session was used'); };
    const job = { ...telco, sources: [telco.sources[1]] };
    await runJob(job, ctx(f, { projectRoot, skipExtract: true }));
    const payload = f.posted.find((p) => p.route === '/ingest').body;
    assert.deepEqual(payload.kpis, [{ key: 'TR_GRAFANA', value: 0.2, date: '2026-12-14' }]);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

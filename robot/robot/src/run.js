import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { log } from '@sales-automation/shared/log';
import { KINDS, emptyPayloadLists } from './kinds.js';
import { mapRecords } from './mapping.js';

// ROBOT_API_URL in robot/.env wins over config/robot.json (e.g. https://point-prod.nrjcallcenter.com/api).
export const apiUrl = (config) => (process.env.ROBOT_API_URL || config.apiUrl).replace(/\/$/, '');

/** api(method, route, body): the Point Prod ingestion API, authenticated with the robot key. */
export function robotApi(config) {
  return async (method, route, body) => {
    const key = process.env[config.apiKeyEnv];
    if (!key) throw new Error(`Missing ${config.apiKeyEnv} in robot/.env`);
    const res = await fetch(`${apiUrl(config)}${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-robot-key': key },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`API ${method} ${route} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
}

/** The latest output file the extractor wrote for this report: what --skip-extract resends. */
export async function latestOutput(projectRoot, source) {
  const dir = path.join(projectRoot, source.workspace, 'output', source.report);
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json')).sort();
  if (files.length === 0) throw new Error(`no output in ${dir}`);
  const file = path.join(dir, files.at(-1));
  return { file, ...JSON.parse(await readFile(file, 'utf8')) };
}

// A source's data: extracted now from its site's shared session, or the latest existing file.
const sourceData = (source, { sessions, skipExtract, projectRoot }) =>
  skipExtract ? latestOutput(projectRoot, source) : sessions.use(source.workspace, (session) => session.extract(source.report));

/**
 * One activity: opens a run on the API, gets each source's data (a failed source is reported in the
 * payload and the others are still sent), then sends the payload; when every source failed, or the
 * data could not be sent, the run is closed as failed so that the API reports it by email.
 * ctx: { api, sessions, projectRoot, skipExtract, trigger }.
 */
export async function runJob(job, ctx) {
  const { api } = ctx;
  log.info(`job ${job.activity}: start (${ctx.trigger}${ctx.skipExtract ? ', existing files' : ''})`);
  const { runId } = await api('POST', '/ingest/runs', { activity: job.activity, trigger: ctx.trigger, host: os.hostname() });

  const payload = { activity: job.activity, team: job.team, runId, sources: [], ...emptyPayloadLists() };
  for (const source of job.sources) {
    try {
      const output = await sourceData(source, ctx);
      payload[KINDS[source.kind].payloadKey].push(...mapRecords(source.kind, output.records, source.fields));
      payload.sources.push({ name: source.name, status: 'success', rows: output.records.length });
      log.info(`job ${job.activity}: ${source.name} OK, ${output.records.length} rows from ${path.relative(ctx.projectRoot, output.file)}`);
    } catch (err) {
      payload.sources.push({ name: source.name, status: 'failed', error: err.message });
      log.error(`job ${job.activity}: ${source.name} failed: ${err.message}`);
    }
  }

  if (payload.sources.every((s) => s.status === 'failed')) {
    await api('POST', `/ingest/runs/${runId}/fail`, { message: 'Toutes les sources ont échoué', sources: payload.sources });
    throw new Error(`job ${job.activity}: every source failed (run #${runId})`);
  }
  const result = await api('POST', '/ingest', payload).catch(async (err) => {
    // The data did not get through: close the run so that the failure is reported by email.
    await api('POST', `/ingest/runs/${runId}/fail`, { message: `Envoi des données impossible : ${err.message}`, sources: payload.sources }).catch(() => {});
    throw err;
  });
  log.info(
    `job ${job.activity}: run #${result.runId} ${result.status}: ${result.salesInserted} new sales / ${result.salesReceived}, ` +
      `${result.leadsReceived} lead rows, ${result.agentsCreated} new agents`,
  );
  return result;
}

/**
 * One pass: the activities one after the other, each one sent before the next starts, all of them
 * extracting from the same sessions (one per site), which are closed at the end whatever happened.
 * Returns the number of activities that failed.
 */
export async function runAll(jobs, ctx) {
  let failures = 0;
  try {
    for (const job of jobs) {
      await runJob(job, ctx).catch((err) => {
        failures++;
        log.error(err.message);
      });
    }
  } finally {
    await ctx.sessions.closeAll();
  }
  return failures;
}

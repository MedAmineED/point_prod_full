import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { log } from '@sales-automation/shared/log';

// Every extractor workspace exposes its site in this module: openSession() and reportNames().
export const SESSION_MODULE = path.join('src', 'session.js');

const importSession = (projectRoot, workspace) => import(pathToFileURL(path.join(projectRoot, workspace, SESSION_MODULE)).href);

// The extractor's own .env only fills what the robot's environment (robot/.env) does not set.
function fillEnvFrom(file) {
  if (!existsSync(file)) return;
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) process.env[key] ??= value;
}

class TimeoutError extends Error {
  timedOut = true;
}

// Rejects with a TimeoutError after ms; the work itself is not stopped (the caller decides what to do with it).
function withTimeout(promise, ms, what) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(`${what} did not finish within ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/** Fails before anything is opened when a source names a report its extractor does not configure. */
export async function checkReports(jobs, { projectRoot, load = importSession }) {
  const names = new Map();
  for (const job of jobs) {
    for (const source of job.sources) {
      if (!names.has(source.workspace)) names.set(source.workspace, await (await load(projectRoot, source.workspace)).reportNames());
      const configured = names.get(source.workspace);
      if (!configured.includes(source.report)) {
        throw new Error(
          `job "${job.activity}" source "${source.name}": report "${source.report}" is not configured in ${source.workspace} ` +
            `(configured: ${configured.join(', ')})`,
        );
      }
    }
  }
}

/**
 * The sites' sessions of one robot pass: one per extractor workspace, opened (that is, signed in) the
 * first time a source needs it, shared by every activity of the pass, all closed by closeAll().
 * - A session that could not be opened stays failed for the whole pass: every later source of that
 *   site reports the same error, and no second sign-in is attempted.
 * - An extraction that overruns timeoutMs fails and the site's session is closed (its browser is
 *   stuck); the next source of that site opens a fresh one.
 */
export function siteSessions({ projectRoot, timeoutMs, load = importSession }) {
  const open = new Map(); // workspace -> session
  const failed = new Map(); // workspace -> the error that kept it from opening

  async function openSite(workspace) {
    fillEnvFrom(path.join(projectRoot, workspace, '.env'));
    log.info(`${workspace}: opening the session`);
    const { openSession } = await load(projectRoot, workspace);
    const opening = openSession();
    return withTimeout(opening, timeoutMs, `${workspace}: opening the session`).catch((err) => {
      // A browser that finishes opening after the time is up is closed, not left behind.
      if (err.timedOut) opening.then((session) => session.close(), () => {}).catch(() => {});
      throw err;
    });
  }

  async function session(workspace) {
    if (failed.has(workspace)) throw new Error(`${workspace}: no session in this pass (${failed.get(workspace).message})`);
    if (!open.has(workspace)) {
      try {
        open.set(workspace, await openSite(workspace));
      } catch (err) {
        failed.set(workspace, err);
        throw err;
      }
    }
    return open.get(workspace);
  }

  async function close(workspace) {
    const current = open.get(workspace);
    open.delete(workspace);
    if (!current) return;
    await withTimeout(current.close(), 30_000, `${workspace}: closing the session`).catch((err) => log.warn(`${workspace}: ${err.message}`));
  }

  return {
    /** Runs fn(session) on the workspace's session, within timeoutMs. */
    async use(workspace, fn) {
      const current = await session(workspace);
      try {
        return await withTimeout(fn(current), timeoutMs, `${workspace}: the extraction`);
      } catch (err) {
        if (err.timedOut) {
          log.warn(`${workspace}: ${err.message}, closing its session`);
          await close(workspace);
        }
        throw err;
      }
    },
    /** The workspaces whose session is open right now. */
    opened: () => [...open.keys()],
    async closeAll() {
      for (const workspace of [...open.keys()]) await close(workspace);
    },
  };
}

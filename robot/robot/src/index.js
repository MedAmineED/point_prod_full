import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { log } from '@sales-automation/shared/log';
import { loadRobotConfig } from './config.js';
import { selectJobs } from './jobs.js';
import { withRobotLock } from './lock.js';
import { robotApi, runAll } from './run.js';
import { msUntilNextSlot, slots } from './schedule.js';
import { checkReports, siteSessions } from './sessions.js';

const ROBOT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT_ROOT = path.resolve(ROBOT_ROOT, '..');

const USAGE = `Usage: npm start -- [--job <activity>]... [--skip-extract] [--schedule]
  (no --job)        every activity of config/robot.json in one pass: one session per site (Salesforce,
                    Diabolocom, Grafana) shared by the activities, each one extracted and sent before the next
  --job <activity>  only this activity (repeatable), run the same way
  --skip-extract    send the latest existing extraction files without opening any session
  --schedule        keep running and repeat the pass at the slots of config "schedule"`;

// One pass under the robot lock: a second robot started meanwhile (another task, a run by hand) waits
// its turn instead of opening the same browser profiles and asking Salesforce for a second sign-in.
function pass(config, jobs, options) {
  log.info(`pass: ${jobs.map((job) => job.activity).join(', ')} (waiting for the robot lock)`);
  const sessions = siteSessions({ projectRoot: PROJECT_ROOT, timeoutMs: config.extractorTimeoutMinutes * 60_000 });
  return withRobotLock(ROBOT_ROOT, () => runAll(jobs, { ...options, api: robotApi(config), sessions, projectRoot: PROJECT_ROOT }));
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      job: { type: 'string', multiple: true },
      'skip-extract': { type: 'boolean' },
      schedule: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (args.help) return console.log(USAGE);

  // Nobody is at the browser window under the robot: a failed sign-in is reported, never waited on.
  process.env.ROBOT_UNATTENDED = '1';

  const config = await loadRobotConfig(ROBOT_ROOT);
  const jobs = selectJobs(config.jobs, args.job);
  const options = { skipExtract: Boolean(args['skip-extract']), trigger: args.schedule ? 'schedule' : 'manual' };
  if (!options.skipExtract) await checkReports(jobs, { projectRoot: PROJECT_ROOT });

  if (!args.schedule) {
    process.exitCode = (await pass(config, jobs, options)) ? 1 : 0;
    return;
  }

  const times = slots(config.schedule).map((m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  log.info(`schedule: ${times.join(', ')} (${config.schedule.timeZone})`);
  for (;;) {
    const wait = msUntilNextSlot(config.schedule);
    log.info(`schedule: next run in ${Math.round(wait / 60_000)} min`);
    await new Promise((resolve) => setTimeout(resolve, wait));
    await pass(config, jobs, options);
  }
}

// A browser can reject out of band (a tab lost in a crash, say) while the pass goes on; the source that
// was using it reports its own error, and the other activities must still be extracted and sent.
process.on('unhandledRejection', (err) => log.warn(`unhandled rejection: ${err?.message ?? err}`));

main().catch((err) => {
  log.error(err.message);
  process.exitCode = 1;
});

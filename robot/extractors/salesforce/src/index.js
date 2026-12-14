import { parseReportArgs, selectReports } from '@sales-automation/shared/cli';
import { log } from '@sales-automation/shared/log';
import { loadConfig } from './config.js';
import { openSession } from './session.js';

const USAGE = `Usage: npm start -- [--report <name>]... [--list-columns]
  --report <name>   run only this report (repeatable); default: all in config/reports/
  --list-columns    print each report's available columns instead of extracting`;

// Command line of the extractor: one session (src/session.js), the selected reports one after the other.
async function main() {
  const args = parseReportArgs(USAGE, { 'list-columns': { type: 'boolean' } });
  if (!args) return;

  const config = await loadConfig();
  const reports = selectReports(config, args.report);

  const session = await openSession({ config });
  try {
    for (const report of reports) {
      if (args['list-columns']) {
        console.log(`\n${report.name}:`);
        console.table(await session.columns(report.name));
      } else {
        await session.extract(report.name);
      }
    }
  } finally {
    await session.close();
  }
}

main().catch((err) => {
  log.error(err.message);
  process.exitCode = 1;
});

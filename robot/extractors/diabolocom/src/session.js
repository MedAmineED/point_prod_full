import path from 'node:path';
import { closeBrowser, launchBrowser } from '@sales-automation/shared/browser';
import { reportNamed } from '@sales-automation/shared/config';
import { writeReport } from '@sales-automation/shared/output';
import { log } from '@sales-automation/shared/log';
import { loadConfig, ROOT } from './config.js';
import { loginDiabolocom } from './auth.js';
import { apiRequest, buildReportRequest, keepQueues, resolveGroupIds } from './api.js';
import { resolvePeriod } from './period.js';
import { toRecords } from './records.js';

export const SITE = 'diabolocom';

/** The names of the reports in config/reports/ (the robot checks its sources against them at start-up). */
export const reportNames = async () => (await loadConfig()).reports.map((report) => report.name);

/**
 * One Diabolocom session: Chrome on the saved profile, signed in once, the groups looked up once,
 * then as many report extractions as wanted, and close(). Shared by every activity of a robot pass.
 * A sign-in that fails closes the browser and rejects.
 */
export async function openSession({ config: given } = {}) {
  const config = given ?? (await loadConfig());
  const { diabolocom } = config;
  const browser = await launchBrowser(config.browser, ROOT);
  let page;
  let groups;
  try {
    page = await loginDiabolocom(browser, diabolocom);
    groups = await apiRequest(page, 'GET', diabolocom.groupsApiPath);
  } catch (err) {
    await closeBrowser(browser).catch(() => {});
    throw err;
  }

  return {
    site: SITE,
    reports: config.reports,
    /** Runs the report for its period and writes output/<report>/<stamp>.{json,csv}; returns { headers, records, file }. */
    async extract(name) {
      const report = reportNamed(config, name);
      const period = resolvePeriod(report.period, diabolocom.timeZone);
      const request = buildReportRequest(report, period, resolveGroupIds(groups, report.groups));
      log.info(`report "${report.name}": ${period.startDate} -> ${period.endDate}, groups ${report.groups.join(', ')}`);

      const response = await apiRequest(page, 'POST', request.path, request.body);
      const all = response.data ?? [];
      // A number total is a row count (paginated results); the by-queue report sends an object of sums instead.
      if (typeof response.total === 'number' && response.total > all.length) {
        throw new Error(`Report "${report.name}": got ${all.length} of ${response.total} rows (the API paginated the result)`);
      }
      const rows = keepQueues(all, report.queues);

      const data = toRecords(rows, report.columns, report.dateColumn, period.label);
      const base = await writeReport(path.resolve(ROOT, config.outputDir), report.name, data, {
        period: { start: period.startDate, end: period.endDate },
        groups: report.groups,
      });
      log.info(`report "${report.name}": ${data.records.length} rows -> ${base}.{json,csv}`);
      return { ...data, file: `${base}.json` };
    },
    close: () => closeBrowser(browser),
  };
}

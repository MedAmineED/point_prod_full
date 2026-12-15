import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { closeBrowser, launchBrowser } from '@sales-automation/shared/browser';
import { reportNamed } from '@sales-automation/shared/config';
import { writeReport } from '@sales-automation/shared/output';
import { log } from '@sales-automation/shared/log';
import { loadConfig, ROOT } from './config.js';
import { openLoginTools } from './auth/loginTools.js';
import { loginSalesforce } from './auth/salesforce.js';
import { signinGuard } from './auth/signinGuard.js';
import { describeFilters, runReport } from './reports/runReport.js';
import { describeColumns, toRecords } from './reports/parse.js';

export const SITE = 'salesforce';

/** The names of the reports in config/reports/ (the robot checks its sources against them at start-up). */
export const reportNames = async () => (await loadConfig()).reports.map((report) => report.name);

/**
 * One Salesforce session: Chrome on the saved profile, signed in once (login-tools opened for the
 * verification code), then as many report extractions as wanted, and close(). Every activity of a
 * robot pass extracts from the same session, so Salesforce sees one sign-in per pass, not one per activity.
 * A sign-in that fails closes the browser and rejects.
 */
export async function openSession({ config: given } = {}) {
  const config = given ?? (await loadConfig());
  const browser = await launchBrowser(config.browser, ROOT);
  let page;
  try {
    // Opening login-tools first means a code is ready as soon as Salesforce asks for it.
    let readCode = config.loginTools.openBeforeSalesforce ? await openLoginTools(browser, config.loginTools) : null;
    const getCode = async (options) => (readCode ??= await openLoginTools(browser, config.loginTools))(options);
    page = await loginSalesforce(browser, config.salesforce, getCode, signinGuard(ROOT));
  } catch (err) {
    await closeBrowser(browser).catch(() => {});
    throw err;
  }

  // A report that fails leaves a screenshot of its page next to the outputs, for the diagnosis.
  const run = async (report) => {
    try {
      return await runReport(page, config.salesforce.appUrl, report, config.browser.timeoutMs);
    } catch (err) {
      const dir = path.resolve(ROOT, config.outputDir, report.name);
      const shot = path.join(dir, `${new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16)}-failed.png`);
      await mkdir(dir, { recursive: true })
        .then(() => page.screenshot({ path: shot }))
        .then(() => log.info(`report "${report.name}": screenshot of the page -> ${shot}`))
        .catch(() => {});
      throw err;
    }
  };
  return {
    site: SITE,
    reports: config.reports,
    /** The columns a report offers ({ column: API name, header: label }), to fill its "columns". */
    async columns(name) {
      return describeColumns(await run(reportNamed(config, name)));
    },
    /** Runs the report and writes output/<report>/<stamp>.{json,csv}; returns { headers, records, file }. */
    async extract(name) {
      const report = reportNamed(config, name);
      const result = await run(report);
      // What Salesforce filtered on, so a filter left to the saved report (such as a record type set to « Toutes ») can be checked in the log.
      log.info(`report "${report.name}": filters applied: ${describeFilters(result).join(' | ')}`);
      const data = toRecords(result, report.columns, report.idColumn, report.rawColumns);
      const base = await writeReport(path.resolve(ROOT, config.outputDir), report.name, data);
      log.info(`report "${report.name}": ${data.records.length} rows -> ${base}.{json,csv}`);
      return { ...data, file: `${base}.json` };
    },
    close: () => closeBrowser(browser),
  };
}

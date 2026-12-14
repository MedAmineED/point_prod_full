import path from 'node:path';
import { closeBrowser, launchBrowser } from '@sales-automation/shared/browser';
import { reportNamed } from '@sales-automation/shared/config';
import { writeReport } from '@sales-automation/shared/output';
import { log } from '@sales-automation/shared/log';
import { loadConfig, ROOT } from './config.js';
import { loginGrafana } from './auth.js';
import { fetchDashboardPanel, readValue, runPanelQuery } from './api.js';
import { readPanelPercent } from './panel-percent.js';

export const SITE = 'grafana';
export const HEADERS = ['KPI', 'Value', 'Date'];

const today = (timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

/** The names of the reports in config/reports/ (the robot checks its sources against them at start-up). */
export const reportNames = async () => (await loadConfig()).reports.map((report) => report.name);

/**
 * One Grafana session: Chrome on the saved profile, signed in once, then as many KPI readings as wanted,
 * and close(). Shared by every activity of a robot pass. A sign-in that fails closes the browser and rejects.
 */
export async function openSession({ config: given } = {}) {
  const config = given ?? (await loadConfig());
  const { grafana } = config;
  const browser = await launchBrowser(config.browser, ROOT);
  let page;
  try {
    page = await loginGrafana(browser, grafana);
  } catch (err) {
    await closeBrowser(browser).catch(() => {});
    throw err;
  }

  return {
    site: SITE,
    reports: config.reports,
    /** Reads the report's KPI and writes output/<report>/<stamp>.{json,csv} (one row); returns { headers, records, file }. */
    async extract(name) {
      const report = reportNamed(config, name);
      const value = report.readMode === 'panel-percent'
        ? await readPanelPercent(page, grafana.baseUrl, report)
        : readValue(await runPanelQuery(page, await fetchDashboardPanel(page, report), report.variables), report);
      const record = { KPI: report.kpi, Value: value, Date: today(grafana.timeZone) };
      const data = { headers: HEADERS, records: [record] };
      const base = await writeReport(path.resolve(ROOT, config.outputDir), report.name, data);
      log.info(`report "${report.name}": ${report.kpi} = ${value ?? 'No data'} -> ${base}.{json,csv}`);
      return { ...data, file: `${base}.json` };
    },
    close: () => closeBrowser(browser),
  };
}

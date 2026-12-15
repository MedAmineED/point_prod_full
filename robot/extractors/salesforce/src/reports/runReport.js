import { log } from '@sales-automation/shared/log';

// Lightning reports return their data through this Aura action, as the standard
// Analytics API JSON (reportMetadata + factMap). Reading it avoids scraping the grid.
const RUN_REPORT_ACTION = 'ReportPage.runReport';

// The page's first action when it opens a report: the report's description (its saved filters and, for
// each filterable column, the values it offers), as the standard Analytics API JSON.
const DESCRIBE_REPORT_ACTION = 'ReportPage.describeReport';

// A filter whose "values" is "all" takes every value the report offers, read from the report's description
// at run time (resolved[index]); until then it is left out of the URL.
const hasAll = (report) => (report.filters ?? []).some((filter) => filter.values === 'all');
const valuesOf = (filter, resolved) => (filter.values === 'all' ? resolved[filter.index] : filter.values);

// fvN overrides the value of the report's Nth filter for this view only (the saved report is not changed).
export function buildReportUrl(appUrl, report, resolved = {}) {
  const params = new URLSearchParams();
  for (const filter of report.filters ?? []) {
    const values = valuesOf(filter, resolved);
    if (values) params.set(`fv${filter.index}`, values.join(','));
  }
  const query = params.toString().replace(/\+/g, '%20');
  return `${appUrl}/lightning/r/Report/${report.reportId}/view${query ? `?${query}` : ''}`;
}

export function extractDescribe(body, reportId) {
  for (const action of body?.actions ?? []) {
    if (action.state !== 'SUCCESS' || !action.returnValue) continue;
    const value = typeof action.returnValue === 'string' ? JSON.parse(action.returnValue) : action.returnValue;
    if (value?.attributes?.reportId === reportId && value.reportMetadata && value.reportExtendedMetadata) return value;
  }
  return null;
}

// The values the report offers for its Nth filter: the column's filterValues, in the description's column
// info (a detail column) or in the report type's columns.
export function offeredValues(describe, index) {
  const column = describe.reportMetadata.reportFilters?.[index]?.column;
  if (!column) throw new Error(`the report has no filter ${index}`);
  const inType = Object.values(describe.reportTypeMetadata?.categories ?? {}).map((category) => category.columns?.[column]).find(Boolean);
  const values = (describe.reportExtendedMetadata?.detailColumnInfo?.[column] ?? inType)?.filterValues?.map((v) => v.name);
  if (!values?.length) throw new Error(`the report offers no values for filter ${index} (${column})`);
  return values;
}

// resolved[index] = every offered value, for each filter whose "values" is "all".
export function resolveAllFilters(describe, report) {
  const resolved = {};
  for (const filter of report.filters ?? []) if (filter.values === 'all') resolved[filter.index] = offeredValues(describe, filter.index);
  return resolved;
}

export function extractReportResult(body, reportId) {
  for (const action of body?.actions ?? []) {
    if (action.state !== 'SUCCESS' || !action.returnValue) continue;
    const value = typeof action.returnValue === 'string' ? JSON.parse(action.returnValue) : action.returnValue;
    if (value?.attributes?.reportId === reportId && value.factMap) return value;
  }
  return null;
}

const asSet = (values) => new Set(values.map((v) => v.trim()));

// Returns the list of configured filters the result does not reflect (empty = all applied).
export function filterMismatches(result, report, resolved = {}) {
  const applied = result.reportMetadata?.reportFilters;
  if (!applied) return [];
  return (report.filters ?? []).filter((filter) => {
    const actual = asSet(String(applied[filter.index]?.value ?? '').split(','));
    const expected = asSet(valuesOf(filter, resolved) ?? []);
    return actual.size !== expected.size || [...expected].some((v) => !actual.has(v));
  });
}

// The filters Salesforce applied to this run, saved ones and overridden ones alike, as "index: column operator value".
export function describeFilters(result) {
  return (result.reportMetadata?.reportFilters ?? []).map((f, i) => `${i}: ${f.column ?? '?'} ${f.operator ?? '='} ${JSON.stringify(f.value ?? '')}`);
}

// A report page that has not delivered its data within timeoutMs is opened once more before giving up:
// Lightning sometimes leaves a report loading for good, and a fresh load of the page runs it.
export const REPORT_ATTEMPTS = 2;

// What the run-report action answered without usable data, for the diagnosis: "STATE (error)" per action.
const describeAnswers = (body) =>
  (body?.actions ?? []).map((a) => `${a.state}${a.error?.length ? ` (${a.error.map((e) => e.message).join('; ')})` : ''}`).join(' / ') || 'unreadable body';

export async function runReport(page, appUrl, report, timeoutMs, attempts = REPORT_ATTEMPTS) {
  // A filter set to "all" needs the report's description first: the page is opened once for it, with the
  // other filters only (that view may never finish running: a saved filter can hold a value Lightning
  // cannot run, which is why "all" exists), then opened again with every offered value set.
  let resolved = {};
  if (hasAll(report)) {
    const describe = await describeReport(page, buildReportUrl(appUrl, report), report, timeoutMs);
    resolved = resolveAllFilters(describe, report);
    for (const [index, values] of Object.entries(resolved)) log.info(`report "${report.name}": fv${index} set to all ${values.length} values the report offers`);
  }
  const url = buildReportUrl(appUrl, report, resolved);
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    log.info(`report "${report.name}": opening ${url.length > 160 ? `${url.slice(0, 160)}… (${url.length} chars)` : url}${attempt > 1 ? ` (attempt ${attempt}/${attempts})` : ''}`);
    try {
      return await runReportOnce(page, url, report, timeoutMs, resolved);
    } catch (err) {
      lastError = err;
      if (attempt < attempts) log.warn(`${err.message}; opening the report page again`);
    }
  }
  throw lastError;
}

// Opens the report page and returns the report's description, the page's first answer.
function describeReport(page, url, report, timeoutMs) {
  return new Promise((resolve, reject) => {
    const done = (settle) => (value) => {
      clearTimeout(timer);
      page.off('response', onResponse);
      settle(value);
    };
    const timer = setTimeout(() => done(reject)(new Error(`Report "${report.name}": no report description received within ${timeoutMs / 1000}s (page at ${page.url()})`)), timeoutMs);
    async function onResponse(response) {
      if (!response.url().includes(DESCRIBE_REPORT_ACTION)) return;
      const describe = extractDescribe(await response.json().catch(() => null), report.reportId);
      if (describe) done(resolve)(describe);
    }
    page.on('response', onResponse);
    log.info(`report "${report.name}": reading its description from ${url}`);
    page.goto(url, { waitUntil: 'domcontentloaded' }).catch(done(reject));
  });
}

function runReportOnce(page, url, report, timeoutMs, resolved = {}) {
  return new Promise((resolve, reject) => {
    let lastMismatch = null;
    const answers = [];
    const done = (settle) => (value) => {
      clearTimeout(timer);
      page.off('response', onResponse);
      settle(value);
    };
    const timer = setTimeout(() => {
      const detail = lastMismatch
        ? `filters not applied: ${lastMismatch.map((f) => `${f.label} (fv${f.index})`).join(', ')}`
        : answers.length
          ? `no usable report data received (run-report answers: ${answers.join(', ')})`
          : `no report data received within ${timeoutMs / 1000}s (page at ${page.url()})`;
      done(reject)(new Error(`Report "${report.name}": ${detail}`));
    }, timeoutMs);

    async function onResponse(response) {
      if (!response.url().includes(RUN_REPORT_ACTION)) return;
      const body = await response.json().catch(() => null);
      const reportResult = extractReportResult(body, report.reportId);
      if (!reportResult) {
        answers.push(describeAnswers(body));
        return;
      }
      const mismatches = filterMismatches(reportResult, report, resolved);
      if (mismatches.length) {
        lastMismatch = mismatches;
        return;
      }
      done(resolve)(reportResult);
    }

    page.on('response', onResponse);
    page.goto(url, { waitUntil: 'domcontentloaded' }).catch(done(reject));
  });
}

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadExtractorConfig } from '@sales-automation/shared/config';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function validateReport(report, file) {
  const fail = (msg) => { throw new Error(`Invalid report config ${file}: ${msg}`); };
  if (!report.name) fail('"name" is required');
  if (!/^00O\w{12,15}$/.test(report.reportId ?? '')) fail('"reportId" must be a Salesforce report id (00O...)');
  for (const filter of report.filters ?? []) {
    if (!Number.isInteger(filter.index) || filter.index < 0) fail(`filter "${filter.label}" needs a numeric "index"`);
    if (filter.values === 'all') continue; // every value the report offers for this filter, read from the report at run time
    if (!Array.isArray(filter.values) || filter.values.length === 0) fail(`filter "${filter.label}" needs "values" (a list, or "all")`);
    if (filter.values.some((v) => v.includes(','))) fail(`filter "${filter.label}" values cannot contain commas`);
  }
  for (const column of report.columns ?? []) {
    if (!column.column || !column.header) fail('each column needs "column" (API name) and "header"');
  }
  for (const column of report.rawColumns ?? []) {
    if ((!column.column && !column.label) || !column.header) fail('each raw column needs "column" (API name) or "label", and "header"');
  }
  return report;
}

export const loadConfig = () => loadExtractorConfig(ROOT, validateReport);

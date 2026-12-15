import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReportUrl, extractDescribe, extractReportResult, filterMismatches, offeredValues, resolveAllFilters } from '../src/reports/runReport.js';
import { describeColumns, toRecords } from '../src/reports/parse.js';
import { toCsv } from '@sales-automation/shared/output';

const report = {
  name: 'sample',
  reportId: '00OAM000000L2D32AK',
  filters: [
    { index: 0, label: 'Equipe', values: ['Supervision_France', 'Conquest'] },
    { index: 2, label: 'Site', values: ['NCC - Tunis'] },
  ],
};

const result = {
  attributes: { reportId: '00OAM000000L2D32AK' },
  allData: true,
  reportMetadata: {
    detailColumns: ['FULL_NAME', 'STAGE_NAME', 'CREATED_DATE'],
    reportFilters: [{ value: 'Supervision_France,Conquest' }, { value: 'X' }, { value: 'NCC - Tunis' }],
  },
  reportExtendedMetadata: {
    detailColumnInfo: { FULL_NAME: { label: 'Propriétaire' }, STAGE_NAME: { label: 'Étape' } },
  },
  factMap: {
    'T!T': {
      rows: [
        { dataCells: [{ label: 'Agent A', value: '005A' }, { label: 'Signé', value: 'Signé' }, { label: '29/10/2026', value: '2026-10-29' }] },
        { dataCells: [{ label: 'Agent B', value: '005B' }, { label: '-', value: null }, { label: '28/10/2026', value: '2026-10-28' }] },
      ],
    },
  },
};

test('buildReportUrl encodes filter overrides as fvN', () => {
  assert.equal(
    buildReportUrl('https://x.lightning.force.com', report),
    'https://x.lightning.force.com/lightning/r/Report/00OAM000000L2D32AK/view' +
      '?fv0=Supervision_France%2CConquest&fv2=NCC%20-%20Tunis',
  );
});

test('extractReportResult finds the report in an Aura response (object or string returnValue)', () => {
  assert.equal(extractReportResult({ actions: [{ state: 'SUCCESS', returnValue: result }] }, report.reportId), result);
  const asString = { actions: [{ state: 'SUCCESS', returnValue: JSON.stringify(result) }] };
  assert.deepEqual(extractReportResult(asString, report.reportId), result);
  assert.equal(extractReportResult({ actions: [{ state: 'SUCCESS', returnValue: result }] }, '00Oother000000000'), null);
});

test('filterMismatches compares configured values to the applied filters', () => {
  assert.deepEqual(filterMismatches(result, report), []);
  const other = { ...report, filters: [{ index: 2, label: 'Site', values: ['MyOpla - Tanger'] }] };
  assert.equal(filterMismatches(result, other).length, 1);
});

test('toRecords returns all columns by default, with labels as headers', () => {
  assert.deepEqual(describeColumns(result).map((c) => c.header), ['Propriétaire', 'Étape', 'CREATED_DATE']);
  const { records } = toRecords(result);
  assert.deepEqual(records[1], { Propriétaire: 'Agent B', Étape: '', CREATED_DATE: '28/10/2026' });
});

test('toRecords selects and renames configured columns, using value when asked', () => {
  const { headers, records } = toRecords(result, [
    { column: 'CREATED_DATE', header: 'Date', use: 'value' },
    { column: 'FULL_NAME', header: 'Agent' },
  ]);
  assert.deepEqual(headers, ['Date', 'Agent']);
  assert.deepEqual(records[0], { Date: '2026-10-29', Agent: 'Agent A' });
});

test('toRecords rejects unknown columns and partial data', () => {
  assert.throws(() => toRecords(result, [{ column: 'NOPE', header: 'x' }]), /Unknown column/);
  assert.throws(() => toRecords({ ...result, allData: false }), /partial data/);
});

test('toCsv quotes cells that need it', () => {
  assert.equal(toCsv(['a', 'b'], [{ a: 'x, y', b: 'say "hi"' }]), 'a,b\n"x, y","say ""hi"""\n');
});

test('toRecords puts the idColumn raw value first', () => {
  const { headers, records } = toRecords(result, [], { column: 'FULL_NAME', header: 'Id' });
  assert.deepEqual(headers, ['Id', 'Propriétaire', 'Étape', 'CREATED_DATE']);
  assert.equal(records[0].Id, '005A');
});

test('rawColumns add the raw value of a column picked by label (e.g. the account id)', () => {
  const { headers, records } = toRecords(result, [], null, [{ label: 'Propriétaire', header: 'Owner Id' }]);
  assert.deepEqual(headers, ['Propriétaire', 'Étape', 'CREATED_DATE', 'Owner Id']);
  assert.equal(records[0]['Owner Id'], '005A');
  assert.throws(() => toRecords(result, [], null, [{ label: 'Nope', header: 'X' }]), /Unknown column label "Nope"/);
});

test('describeFilters lists every applied filter with its position, so a filter left to the saved report shows in the log', async () => {
  const { describeFilters } = await import('../src/reports/runReport.js');
  const result = { reportMetadata: { reportFilters: [
    { column: 'Opportunity.Equipe__c', operator: 'equals', value: 'Sales - Mkt - KAM  - Strat' },
    { column: 'RECORDTYPE', operator: 'equals', value: '' },
    { column: 'Opportunity.Site__c', operator: 'equals', value: 'NCC - Tunis' },
  ] } };
  assert.deepEqual(describeFilters(result), [
    '0: Opportunity.Equipe__c equals "Sales - Mkt - KAM  - Strat"',
    '1: RECORDTYPE equals ""',
    '2: Opportunity.Site__c equals "NCC - Tunis"',
  ]);
  assert.deepEqual(describeFilters({}), []);
});

test('the B2B report pins the team and the site and takes every record type the report offers', async () => {
  const { readFile } = await import('node:fs/promises');
  const report = JSON.parse(await readFile(new URL('../config/reports/ncc-tunis-b2b-daily-sales.json', import.meta.url), 'utf8'));
  assert.deepEqual(report.filters.map((f) => [f.index, f.values === 'all' ? 'all' : f.values.length]), [[0, 1], [1, 'all'], [2, 1]]);
  assert.match(report.description, /Toutes/);
});

const describeBody = {
  actions: [{ state: 'SUCCESS', returnValue: {
    attributes: { reportId: '00OAM000000L2D32AK' },
    reportMetadata: { reportFilters: [{ column: 'User.Equipe__c', operator: 'equals', value: 'IVR1' }, { column: 'RECORDTYPE', operator: 'equals', value: ',France : Opportunité Box,Old type' }, { column: 'User.AssignementSite__c', operator: 'equals', value: 'NCC - Tunis' }] },
    reportExtendedMetadata: { detailColumnInfo: { RECORDTYPE: { filterValues: [{ name: 'France : Opportunité Box', label: 'France : Opportunité Box' }, { name: 'France : Opportunité Mobile', label: 'France : Opportunité Mobile' }] } } },
    reportTypeMetadata: { categories: { Opp: { columns: { 'User.Equipe__c': { filterValues: [{ name: 'IVR1' }, { name: 'Conquest' }] } } } } },
  } }],
};
const allReport = { name: 'all', reportId: '00OAM000000L2D32AK', filters: [{ index: 0, label: 'Equipe', values: ['IVR1'] }, { index: 1, label: 'Type', values: 'all' }, { index: 2, label: 'Site', values: ['NCC - Tunis'] }] };

test('a filter set to "all" is left out of the URL until resolved, then carries every offered value', () => {
  assert.equal(buildReportUrl('https://x.lightning.force.com', allReport), 'https://x.lightning.force.com/lightning/r/Report/00OAM000000L2D32AK/view?fv0=IVR1&fv2=NCC%20-%20Tunis');
  const resolved = resolveAllFilters(extractDescribe(describeBody, '00OAM000000L2D32AK'), allReport);
  assert.deepEqual(resolved, { 1: ['France : Opportunité Box', 'France : Opportunité Mobile'] }, 'from the report, not from its saved (stale, empty-valued) filter');
  assert.equal(buildReportUrl('https://x.lightning.force.com', allReport, resolved), 'https://x.lightning.force.com/lightning/r/Report/00OAM000000L2D32AK/view?fv0=IVR1&fv1=France%20%3A%20Opportunit%C3%A9%20Box%2CFrance%20%3A%20Opportunit%C3%A9%20Mobile&fv2=NCC%20-%20Tunis');
});

test('offered values come from the detail column info, else from the report type columns; none is an error', () => {
  const describe = extractDescribe(describeBody, '00OAM000000L2D32AK');
  assert.deepEqual(offeredValues(describe, 0), ['IVR1', 'Conquest']);
  assert.throws(() => offeredValues(describe, 2), /offers no values for filter 2 \(User\.AssignementSite__c\)/);
  assert.throws(() => offeredValues(describe, 7), /no filter 7/);
  assert.equal(extractDescribe(describeBody, '00Oother'), null);
});

test('filterMismatches checks a resolved "all" filter against the applied values', () => {
  const resolved = { 1: ['A', 'B'] };
  const applied = (value) => ({ reportMetadata: { reportFilters: [{ value: 'IVR1' }, { value }, { value: 'NCC - Tunis' }] } });
  assert.deepEqual(filterMismatches(applied('B,A'), allReport, resolved), []);
  assert.equal(filterMismatches(applied(',A,B'), allReport, resolved).length, 1, 'an empty value in the applied filter is a mismatch');
});

// A report page: goto() delivers the run-report answer `body` on the goto number `answerOn` (never when 0).
function fakeReportPage({ answerOn = 1, body, describe = null }) {
  const listeners = new Set();
  const opened = [];
  return {
    gotos: () => opened.length,
    opened,
    url: () => 'https://papernest.lightning.force.com/lightning/r/Report/00OX/view',
    on: (event, fn) => listeners.add(fn),
    off: (event, fn) => listeners.delete(fn),
    goto: async (url) => {
      opened.push(url);
      if (describe) for (const fn of [...listeners]) await fn({ url: () => 'https://papernest.lightning.force.com/aura?r=0&ReportPage.describeReport=1', json: async () => describe });
      if (opened.length !== answerOn) return;
      for (const fn of [...listeners]) await fn({ url: () => 'https://papernest.lightning.force.com/aura?r=1&ReportPage.runReport=1', json: async () => body });
    },
  };
}
const reportX = { name: 'x', reportId: '00OX', filters: [] };
const goodBody = { actions: [{ state: 'SUCCESS', returnValue: { attributes: { reportId: '00OX' }, factMap: { 'T!T': {} }, reportMetadata: {} } }] };

test('runReport: the data of the first load is returned, no second load', async () => {
  const { runReport } = await import('../src/reports/runReport.js');
  const page = fakeReportPage({ answerOn: 1, body: goodBody });
  assert.equal((await runReport(page, 'https://papernest.lightning.force.com', reportX, 50)).attributes.reportId, '00OX');
  assert.equal(page.gotos(), 1);
});

test('runReport: a report page that delivers nothing within the time limit is opened once more', async () => {
  const { runReport } = await import('../src/reports/runReport.js');
  const page = fakeReportPage({ answerOn: 2, body: goodBody });
  assert.equal((await runReport(page, 'https://papernest.lightning.force.com', reportX, 50)).attributes.reportId, '00OX');
  assert.equal(page.gotos(), 2);
});

test('runReport: still nothing after the second load: the failure says so, with the page', async () => {
  const { runReport } = await import('../src/reports/runReport.js');
  const page = fakeReportPage({ answerOn: 0 });
  await assert.rejects(
    runReport(page, 'https://papernest.lightning.force.com', reportX, 50),
    /Report "x": no report data received within 0\.05s \(page at https:\/\/papernest\.lightning\.force\.com\/lightning\/r\/Report\/00OX\/view\)/,
  );
  assert.equal(page.gotos(), 2);
});

test('runReport: an answer without usable data is reported as such, with its state and error', async () => {
  const { runReport } = await import('../src/reports/runReport.js');
  const page = fakeReportPage({ answerOn: 1, body: { actions: [{ state: 'ERROR', error: [{ message: 'Report not found' }] }] } });
  await assert.rejects(
    runReport(page, 'https://papernest.lightning.force.com', reportX, 50, 1),
    /Report "x": no usable report data received \(run-report answers: ERROR \(Report not found\)\)/,
  );
});

test('runReport with an "all" filter: one load for the description, then the run with every offered value', async () => {
  const { runReport } = await import('../src/reports/runReport.js');
  const report = { name: 'x', reportId: '00OAM000000L2D32AK', filters: [{ index: 1, label: 'Type', values: 'all' }] };
  const data = { actions: [{ state: 'SUCCESS', returnValue: { attributes: { reportId: '00OAM000000L2D32AK' }, factMap: { 'T!T': {} }, reportMetadata: { reportFilters: [{ value: 'IVR1' }, { value: 'France : Opportunité Box,France : Opportunité Mobile' }] } } }] };
  // The data arrives on the second load only: the first one, without the filter, is the description's.
  const page = fakeReportPage({ answerOn: 2, body: data, describe: describeBody });
  const result = await runReport(page, 'https://papernest.lightning.force.com', report, 50);
  assert.equal(result.attributes.reportId, '00OAM000000L2D32AK');
  assert.deepEqual(page.opened, [
    'https://papernest.lightning.force.com/lightning/r/Report/00OAM000000L2D32AK/view',
    'https://papernest.lightning.force.com/lightning/r/Report/00OAM000000L2D32AK/view?fv1=France%20%3A%20Opportunit%C3%A9%20Box%2CFrance%20%3A%20Opportunit%C3%A9%20Mobile',
  ]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Notification, NotificationTable } from './mail.service';
import { renderHtml, renderText } from './mail.template';

const base: Notification = {
  event: 'runFailed',
  tone: 'error',
  subject: 'Sujet',
  title: 'Titre',
  lead: 'Résumé',
  facts: [['Run', '#12']],
};
const NOW = new Date('2026-11-02T13:30:00Z');

test('values coming from outside are escaped', () => {
  const html = renderHtml({ ...base, lead: '<script>x</script>', sources: [{ name: 'grafana', status: 'failed', error: 'a < b & "c"' }] }, NOW, 'Africa/Tunis');
  assert.ok(!html.includes('<script>x'));
  assert.ok(html.includes('a &lt; b &amp; &quot;c&quot;'));
});

test('the totals and the KPI are at the top of the point prod email, before the table', () => {
  const html = renderHtml(
    {
      ...base,
      summary: [{ label: 'Lead', value: '469' }, { label: 'TR', value: '12,5 %' }],
      kpis: [{ label: 'TR_GRAFANA', value: '7 %', level: 'good' }],
      lists: [{ title: 'Activité', meta: '1 agent', stats: [], table: { columns: ['Nom', 'TR'], rows: [['1. A', '50,0 %']], totals: ['Total', '12,5 %'] } }],
    },
    NOW,
    'Africa/Tunis',
  );
  assert.ok(html.indexOf('469') < html.indexOf('TR_GRAFANA'));
  assert.ok(html.indexOf('TR_GRAFANA') < html.indexOf('Classement par TR'));
  assert.ok(html.includes('#1F8A5B'));
});

const list = (title: string, agent: string) => ({ title, meta: '1 agent', stats: [{ label: 'Lead', value: '12' }, { label: 'TR', value: '10,0 %', main: true }], table: { columns: ['Nom', 'TR'], rows: [[agent, '10,0 %']], totals: ['Total', '10,0 %'] } });

test('each ranking uses its own full-width row instead of sharing a narrow email row', () => {
  const html = renderHtml({ ...base, lists: ['Activité', 'E1', 'E2', 'E3'].map((t) => list(t, `Agent ${t}`)) }, NOW, 'Africa/Tunis');
  assert.equal(html.match(/class="point-prod-list"/g)?.length, 4);
  assert.ok(!html.includes('display:inline-block;width:100%'));
  assert.ok(html.includes('table-layout:fixed'));
  assert.ok(html.indexOf('Agent E1') < html.indexOf('Agent E2'));
});

test('each list header shows its totals', () => {
  const html = renderHtml({ ...base, lists: [list('Activité', 'A')] }, NOW, 'Africa/Tunis');
  assert.ok(html.indexOf('>Lead<') < html.indexOf('>12<'));
  assert.ok(html.indexOf('>12<') < html.indexOf('>Nom<'));
});

test('one or multiple rankings keep the same readable email width', () => {
  const html = renderHtml({ ...base, lists: [list('Activité', 'A')] }, NOW, 'Africa/Tunis');
  assert.ok(html.includes('max-width:760px'));
  assert.ok(!html.includes('max-width:1181px'));
});

test('list names and team names are escaped, and the text version names each list', () => {
  const lists = [list('<b>Équipe</b>', 'A'), list('E2', 'B')];
  assert.ok(renderHtml({ ...base, lists }, NOW, 'Africa/Tunis').includes('&lt;b&gt;Équipe'));
  assert.match(renderText({ ...base, lists }, NOW, 'Africa/Tunis'), /E2 \(1 agent\)/);
});

const ranking = (table: NotificationTable) => renderHtml({ ...base, lists: [{ title: 'Activité', meta: '2 agents', stats: [], table }] }, NOW, 'Africa/Tunis');

test('every figure sits under its heading: one alignment for both, equal figure columns, figures on one line', () => {
  const html = ranking({ columns: ['Nom & Prénom', 'Lead', 'L. transf.', 'Cl. transf.', 'TR global'], rows: [['1. Ala Naouali', '11', '1', '0', '36,36 %']], totals: ['Total', '104', '22', '2', '22,12 %'] });
  assert.ok(!html.includes('<th'));
  assert.match(html, /<td width="14\.71%" align="right" style="width:14\.71%;text-align:right;[^>]*>Cl\. transf\.<\/td>/);
  assert.equal(html.match(/<col width="14\.71%"/g)?.length, 4);
  assert.match(html, /<col width="41\.18%"/);
  assert.match(html, /align="right" style="[^"]*white-space:nowrap;[^"]*">36,36 %<\/td>/);
  assert.match(html, /align="left" style="[^"]*overflow-wrap:anywhere;[^"]*">1\. Ala Naouali<\/td>/);
  assert.ok(html.includes('white-space:normal;vertical-align:bottom;border-bottom:1px solid #0E1A2B'));
  assert.ok(!html.includes('overflow-wrap:anywhere;vertical-align:bottom'));
  assert.ok(html.includes('min-width:366px'));
});

test('related columns share a heading and a line before them', () => {
  const html = ranking({ columns: ['Nom', 'Lead', 'L. transf.', 'Clients', 'TR'], rows: [['1. A', '1', '2', '3', '4 %']], totals: ['Total', '1', '2', '3', '4 %'], columnGroups: [{ label: 'Leads', first: 1, last: 2 }, { label: 'Clients', first: 3, last: 3 }] });
  assert.match(html, /<tr><td style="padding:0"><\/td><td colspan="2" align="center" style="[^"]*text-transform:uppercase;[^"]*">Leads<\/td><td colspan="1"[^>]*>Clients<\/td><td style="padding:0"><\/td><\/tr>/);
  assert.equal(html.match(/border-left:1px solid #E3E6EB;/g)?.length, 8); // the two group headings, then the first column of each group in the heading, the row and the total
  assert.ok(!ranking({ columns: ['Nom', 'TR'], rows: [], totals: ['Total', '4 %'] }).includes('colspan'));
});

test("column headings take the indicator color of the web's table", () => {
  const html = ranking({ columns: ['Nom', 'Lead', 'TR'], rows: [], totals: ['Total', '1', '4 %'], columnTones: [null, 'teal', 'green'] });
  assert.match(html, /color:#0B8288">Lead<\/td>/);
  assert.match(html, /color:#1D8A54">TR<\/td>/);
  assert.match(html, /color:#5F6B7A">Nom<\/td>/);
});

test('the KPI sits on the same line as the totals', () => {
  const html = renderHtml({ ...base, summary: [{ label: 'Lead', value: '469' }], kpis: [{ label: 'TR_GRAFANA', value: '7 %', level: 'good' }] }, NOW, 'Africa/Tunis');
  const line = html.slice(html.indexOf('>Lead<'), html.indexOf('TR_GRAFANA'));
  assert.ok(!line.includes('</tr>'));
  assert.equal(html.match(/<td width="50%"/g)?.length, 2);
});

test('the status band and the status line can be left out', () => {
  const html = renderHtml({ ...base, label: null, lead: undefined }, NOW, 'Africa/Tunis');
  assert.ok(!html.includes('Échec'));
  assert.ok(!html.includes('Résumé'));
  assert.ok(renderHtml(base, NOW, 'Africa/Tunis').includes('Échec'));
});

test('a very long source error is cut', () => {
  const html = renderHtml({ ...base, sources: [{ name: 'salesforce', status: 'failed', error: 'x'.repeat(5000) }] }, NOW, 'Africa/Tunis');
  assert.ok(!html.includes('x'.repeat(501)));
});

test('the send time is shown in the business time zone', () => {
  assert.match(renderText(base, NOW, 'Africa/Tunis'), /14:30/);
});

test('the text version lists sources and the action to take', () => {
  const text = renderText({ ...base, action: 'Relancer', sources: [{ name: 'diabolocom', status: 'success', rows: 3 }] }, NOW, 'Africa/Tunis');
  assert.match(text, /À faire : Relancer/);
  assert.match(text, /diabolocom : OK \(3 lignes\)/);
});

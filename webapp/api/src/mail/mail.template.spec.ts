import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Notification } from './mail.service';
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

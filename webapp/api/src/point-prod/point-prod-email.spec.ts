import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b2b } from '../activities/definitions/b2b';
import { telco } from '../activities/definitions/telco';
import { renderHtml } from '../mail/mail.template';
import { pointProdEmailLists, pointProdEmailTable, PointProdRow } from './point-prod.service';

const row = (agentId: number, name: string, teamId: number, client: number): PointProdRow => ({
  agentId,
  name,
  teamId,
  teamName: `Équipe ${teamId}`,
  matricule: null,
  email: null,
  lead: client ? 10 : 0,
  vente: client,
  client,
  cyber: 0,
  tr: client ? client / 10 : null,
});

const table = (rows: PointProdRow[]) => ({ columns: telco.columns, rows, totals: telco.computeTotals(rows) });

test('original TR colors use exact 5% and 7% boundaries, including zero and missing values', () => {
  const rates = [0, 0.049999, 0.05, 0.069999, 0.07, 0.2, null];
  const data = table(rates.map((tr, i) => ({ ...row(i + 1, `Agent ${i}`, 1, 0), tr })));
  const index = data.columns.findIndex(c => c.key === 'tr');
  const email = pointProdEmailTable(data) as any;
  assert.deepEqual(email.cellLevels?.map((levels: any[]) => levels[index]), ['bad', 'bad', 'warn', 'warn', 'good', 'good', null]);
  assert.equal(email.totalLevels?.[index], null);
  assert.ok(email.cellLevels.every((levels: any[]) => levels.filter(Boolean).length <= 1));
  const html = renderHtml({ event: 'published', subject: 'Test', title: 'Test', tone: 'info', facts: [], lists: pointProdEmailLists(telco, data) }, new Date('2026-11-05T12:00:00Z'), 'Africa/Tunis');
  assert.match(html, /color:#C8341B;[^>]*>0,0 %/);
  assert.match(html, /color:#B86E00;[^>]*>5,0 %/);
  assert.match(html, /color:#1F8A5B;[^>]*>7,0 %/);
});

const b2bRow = (agentId: number, name: string): PointProdRow => ({
  agentId, name, teamId: 1, teamName: 'Équipe 1', matricule: null, email: null,
  leadTotal: 10, leadTransfert: 4, leadEntrant: 6, clientTotal: 2, clientTransfert: 1, clientEntrant: 1, trTransfert: 0.25, trEntrant: 1 / 6, trGlobal: 0.2,
});

test('the B2B email groups the lead, client and TR columns under one heading each, colored as in the web', () => {
  const rows = [b2bRow(1, 'A'), b2bRow(2, 'B')];
  const { table: email } = pointProdEmailLists(b2b, { columns: b2b.columns, rows, totals: b2b.computeTotals(rows) })[0];
  assert.deepEqual(email.columnGroups, [{ label: 'Leads', first: 1, last: 3 }, { label: 'Clients', first: 4, last: 6 }, { label: 'Taux de transformation', first: 7, last: 9 }]);
  assert.deepEqual(email.columnTones, [null, 'teal', 'indigo', 'gold', 'teal', 'indigo', 'gold', 'indigo', 'gold', 'green']);
  assert.equal(pointProdEmailTable(table([row(1, 'A', 1, 2)])).columnGroups, undefined);
});

test('one team gives the activity list only', () => {
  const lists = pointProdEmailLists(telco, table([row(1, 'A', 1, 2)]));
  assert.deepEqual(lists.map((l) => l.title), ["Toute l'activité"]);
});

test('the activity comes first, then each team with its own ranking and totals', () => {
  const lists = pointProdEmailLists(telco, table([row(1, 'A', 1, 3), row(2, 'B', 2, 2), row(3, 'C', 1, 1), row(4, 'D', 2, 0)]));
  assert.deepEqual(lists.map((l) => l.title), ["Toute l'activité", 'Équipe 1', 'Équipe 2']);
  assert.equal(lists[0].table.rows[1][0], '2. B');
  assert.equal(lists[2].table.rows[0][0], '1. B');
  assert.equal(lists[2].table.rows[1][0], 'D');
  assert.deepEqual(lists[2].table.quietRows, [1]);
  assert.deepEqual(lists[1].stats.map((x) => [x.label, x.value]), [['Lead', '20'], ['Vente', '4'], ['Client', '4'], ['Cyber', '0'], ['TR', '20,0 %']]);
  assert.deepEqual(lists[1].stats.filter((x) => x.main).map((x) => x.label), ['TR']);
  assert.equal(lists[0].meta, '4 agents');
});

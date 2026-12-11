import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCorrection, columnLevel, kpiLevel } from './activity-definition';
import { definitionFor } from './registry';

test('Energy counts COMP separately from Vente while deduplicating all client phones', () => {
  const energy = definitionFor('energy');
  const sales = [
    { externalId: '1', opportunityName: 'EDF - ENERGY-1', phone: '+33 6 12 34 56 78', isCyber: false },
    { externalId: '2', opportunityName: 'ENGIE - ENERGY-2', phone: '06 12 34 56 78', isCyber: false },
    { externalId: '3', opportunityName: 'papernest - COMP-WQZTG5786', phone: '07 00 00 00 00', isCyber: false },
  ];
  assert.deepEqual(energy.computeRow({ sales, leads: 20 }), { lead: 20, vente: 2, client: 2, cc: 1, tr: 0.1, trCc: 0.5 });
  assert.equal(energy.classifySale(sales[2]).isCyber, false, 'CC must never be stored as cybersecurity');
  assert.deepEqual(energy.columns.map(c => c.label), ['Nom & Prénom', 'Lead', 'Vente', 'Client', 'CC', 'TR', 'TR_CC']);
});

test('Energy COMP detection ignores case and phone-less opportunities remain distinct clients', () => {
  const sales = [
    { externalId: '1', opportunityName: 'papernest - comp-ABC', phone: '', isCyber: false },
    { externalId: '2', opportunityName: 'Energy', phone: null, isCyber: false },
  ];
  assert.deepEqual(definitionFor('energy').computeRow({ sales, leads: 0 }), { lead: 0, vente: 1, client: 2, cc: 1, tr: null, trCc: 0.5 });
});

test('Energy totals and corrected TR use total Client / total Lead, never mean row rates', () => {
  const energy = definitionFor('energy');
  assert.deepEqual(energy.computeTotals([
    { lead: 10, vente: 2, client: 1, cc: 1, tr: 0.1 },
    { lead: 90, vente: 3, client: 4, cc: 2, tr: 4 / 90 },
  ]), { lead: 100, vente: 5, client: 5, cc: 3, tr: 0.05, trCc: 0.6 });
  assert.equal(applyCorrection(energy, { lead: 20, client: 1, cc: 1, vente: 2, tr: 0.05 }, { client: 3 }).tr, 0.15);
});

test('Energy TR and Grafana TR use exact 10 and 15 percent boundaries without rounding up', () => {
  const energy = definitionFor('energy');
  const kpi = energy.kpis!.find(k => k.key === 'TR_GRAFANA')!;
  const tr = energy.columns.find(c => c.key === 'tr')!;
  for (const [value, expected] of [[0, 'bad'], [0.05, 'bad'], [0.099999, 'bad'], [0.1, 'warn'], [0.149999, 'warn'], [0.15, 'good'], [0.2, 'good']] as const) {
    assert.equal(kpiLevel(kpi, value), expected);
    assert.equal(columnLevel(value, tr), expected);
  }
  assert.equal(kpiLevel(kpi, null), null);
});

test('Energy QoS is red through 85 percent, orange strictly above 85 and below 90, green from 90', () => {
  const energy = definitionFor('energy');
  const qos = energy.kpis!.find(k => k.key === 'QOS_GRAFANA')!;
  for (const [value, expected] of [[0, 'bad'], [0.849999, 'bad'], [0.85, 'bad'], [0.850001, 'warn'], [0.854, 'warn'], [0.86, 'warn'], [0.89, 'warn'], [0.899999, 'warn'], [0.90, 'good'], [1, 'good']] as const) assert.equal(kpiLevel(qos, value), expected);
  assert.equal(kpiLevel(qos, null), null);
  assert.match(qos.hint!, /Conquest Energy/);
  assert.match(definitionFor('telco').kpis!.find(k => k.key === 'QOS_GRAFANA')!.hint!, /Conquest Box/);
});

test('Energy threshold changes preserve Telco classification and rounding', () => {
  const telco = definitionFor('telco');
  assert.equal(columnLevel(0.07, telco.columns.find(c => c.key === 'tr')!), 'good');
  assert.equal(kpiLevel(telco.kpis!.find(k => k.key === 'TR_GRAFANA')!, 0.0654), 'good');
  const qos = telco.kpis!.find(k => k.key === 'QOS_GRAFANA')!;
  assert.equal(kpiLevel(qos, 0.854), 'bad');
  assert.equal(kpiLevel(qos, 0.896), 'good');
});

test('TR_CC is CC / Client with the screenshot bands: green from 15 %, orange from 10 % to 14.99 %, red below 10 %', () => {
  const energy = definitionFor('energy');
  const trCc = energy.columns.find(c => c.key === 'trCc')!;
  for (const [value, expected] of [[0, 'bad'], [0.0999, 'bad'], [0.1, 'warn'], [0.1499, 'warn'], [0.15, 'good'], [0.5, 'good']] as const) assert.equal(columnLevel(value, trCc), expected);
  assert.equal(columnLevel(null, trCc), null);
  assert.equal(energy.computeRow({ sales: [], leads: 3 }).trCc, null, 'no client gives no rate, not 0 %');
  assert.equal(applyCorrection(energy, { lead: 20, client: 4, cc: 1, vente: 3, tr: 0.2, trCc: 0.25 }, { client: 10 }).trCc, 0.1, 'a corrected Client moves TR_CC');
});

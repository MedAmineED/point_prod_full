import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCorrection, columnLevel, kpiLevel } from './activity-definition';
import { definitionFor } from './registry';

const def = definitionFor('inbound-energy');
const sale = (externalId: string, recordType: string, phone: string | null) =>
  ({ externalId, opportunityName: `papernest - ${externalId}`, recordType, phone, isCyber: false });

test('Inbound Energy counts each product from the record type and Client from the distinct phones of the other sales', () => {
  const sales = [
    sale('1', 'France : Opportunité Energie', '+33 6 12 34 56 78'),
    sale('2', 'France : Opportunité Compensation Carbone', '06 12 34 56 78'),
    sale('3', 'France : Opportunité Assurance Affinitaire', '06 12 34 56 78'),
    sale('4', 'France : Opportunité Thermostat', '07 00 00 00 00'),
    sale('5', 'France : Opportunité Maintenance Habitation', '07 00 00 00 00'),
    sale('6', 'France : Opportunité Compensation Carbone', null),
  ];
  assert.deepEqual(def.computeRow({ sales, leads: 20 }), {
    lead: 20, client: 1, cc: 2, hs: 1, voltalis: 1, proxy: 1,
    tr: 1 / 20, trCc: 2, trHs: 1, trVoltalis: 1, trProxy: 1,
  });
});

test('Inbound Energy has no Vente column and shows the TR per product', () => {
  assert.deepEqual(def.columns.map((c) => c.label), ['Nom & Prénom', 'Lead', 'Client', 'CC', 'HS', 'Voltalis', 'Proxy', 'TR', '% CC', '% HS', '% Voltalis', '% Proxy']);
  assert.equal(def.columns.find((c) => c.primary)?.key, 'tr');
  assert.equal(def.describeSale({ opportunityName: 'x', recordType: 'France : Opportunité Thermostat', isCyber: false }), 'Voltalis');
  assert.equal(def.describeSale({ opportunityName: 'x', recordType: 'France : Opportunité Energie', isCyber: false }), 'France : Opportunité Energie');
});

test('Inbound Energy rates are null without a divisor; totals use sums, corrections move the rates', () => {
  assert.deepEqual(def.computeRow({ sales: [], leads: 0 }), { lead: 0, client: 0, cc: 0, hs: 0, voltalis: 0, proxy: 0, tr: null, trCc: null, trHs: null, trVoltalis: null, trProxy: null });
  const totals = def.computeTotals([
    { lead: 10, client: 2, cc: 1, hs: 0, voltalis: 0, proxy: 1 },
    { lead: 30, client: 6, cc: 3, hs: 2, voltalis: 1, proxy: 0 },
  ]);
  assert.deepEqual(totals, { lead: 40, client: 8, cc: 4, hs: 2, voltalis: 1, proxy: 1, tr: 0.2, trCc: 0.5, trHs: 0.25, trVoltalis: 0.125, trProxy: 0.125 });
  const corrected = applyCorrection(def, { lead: 10, client: 2, cc: 1, hs: 0, voltalis: 0, proxy: 0 }, { client: 4, hs: 1 });
  assert.equal(corrected.tr, 0.4);
  assert.equal(corrected.trCc, 0.25);
  assert.equal(corrected.trHs, 0.25);
});

test('Inbound Energy colours follow the team sheet: TR 25/20, TR_CC 33, TR_HS 30, Voltalis and Proxy uncoloured', () => {
  const level = (key: string, value: number) => columnLevel(value, def.columns.find((c) => c.key === key)!);
  assert.deepEqual([0.1999, 0.2, 0.2499, 0.25, 0.6].map((v) => level('tr', v)), ['bad', 'warn', 'warn', 'good', 'good']);
  assert.deepEqual([0.3299, 0.33, 0.3333].map((v) => level('trCc', v)), ['bad', 'good', 'good']);
  assert.deepEqual([0.2999, 0.3, 1].map((v) => level('trHs', v)), ['bad', 'good', 'good']);
  assert.equal(level('trVoltalis', 0.5), null);
  assert.equal(level('trProxy', 0.25), null);
  for (const key of ['TR_GRAFANA', 'TR_GRAFANA_SITE']) {
    const kpi = def.kpis!.find((k) => k.key === key)!;
    assert.deepEqual([0.1999, 0.2, 0.2428, 0.25].map((v) => kpiLevel(kpi, v)), ['bad', 'warn', 'warn', 'good']);
    assert.equal(kpiLevel(kpi, null), null);
  }
  assert.equal(kpiLevel(def.kpis!.find((k) => k.key === 'QOS_GRAFANA')!, 0.95), 'good');
});

test('Inbound Energy percents and Grafana KPIs show 2 decimals; Telco and Energy keep their own', () => {
  assert.deepEqual(def.columns.filter((c) => c.format === 'percent').map((c) => c.decimals), [2, 2, 2, 2, 2]);
  assert.deepEqual(def.kpis!.map((k) => k.decimals), [2, 2, 2]);
  for (const other of ['telco', 'energy']) {
    assert.ok(definitionFor(other).columns.every((c) => c.decimals === undefined));
    assert.ok(definitionFor(other).kpis!.every((k) => k.decimals === undefined));
  }
});

// Asked on 26 November: a product sale (CC, HS, Voltalis, Proxy) is counted in its own column only, never as a client.
test('Inbound Energy does not count CC, HS, Voltalis or Proxy sales as clients', () => {
  const sales = [
    sale('1', 'France : Opportunité Energie', '06 00 00 00 01'),
    sale('2', 'France : Opportunité Energie', '06 00 00 00 02'),
    sale('3', 'France : Opportunité Thermostat', '06 00 00 00 03'),
    sale('4', 'France : Opportunité Thermostat', '06 00 00 00 04'),
    sale('5', 'France : Opportunité Thermostat', '06 00 00 00 05'),
  ];
  const row = def.computeRow({ sales, leads: 10 });
  assert.equal(row.client, 2);
  assert.equal(row.voltalis, 3);
  assert.equal(row.tr, 0.2);
  assert.equal(def.computeRow({ sales: sales.slice(2), leads: 10 }).client, 0);
  const products = [
    sale('6', 'France : Opportunité Compensation Carbone', '06 00 00 00 06'),
    sale('7', 'France : Opportunité Assurance Affinitaire', '06 00 00 00 07'),
    sale('8', 'France : Opportunité Maintenance Habitation', '06 00 00 00 08'),
  ];
  const mixed = def.computeRow({ sales: [...sales, ...products], leads: 10 });
  assert.deepEqual([mixed.client, mixed.cc, mixed.hs, mixed.voltalis, mixed.proxy], [2, 1, 1, 3, 1]);
  assert.equal(def.computeRow({ sales: products, leads: 10 }).client, 0);
});

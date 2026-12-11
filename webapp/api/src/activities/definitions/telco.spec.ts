import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCorrection, kpiLevel } from './activity-definition';
import { telco } from './telco';

const trGrafana = telco.kpis!.find((k) => k.key === 'TR_GRAFANA')!;

test('a correction replaces the value and TR follows', () => {
  const row = { lead: 10, vente: 2, client: 1, cyber: 1, tr: 0.1 };
  assert.deepEqual(applyCorrection(telco, row, { client: 5 }), { lead: 10, vente: 2, client: 5, cyber: 1, tr: 0.5 });
  assert.deepEqual(applyCorrection(telco, row, { lead: 0 }), { lead: 0, vente: 2, client: 1, cyber: 1, tr: null });
});

test('without a correction the row is unchanged', () => {
  const row = { lead: 10, tr: 0.1 };
  assert.equal(applyCorrection(telco, row), row);
});

test('agents are ranked by TR', () => {
  assert.equal(telco.columns.find((c) => c.primary)?.key, 'tr');
});

test('TR_GRAFANA: 7 % or more is good, 5 to under 7 % is warn, under 5 % is bad', () => {
  assert.equal(kpiLevel(trGrafana, 0.07), 'good');
  assert.equal(kpiLevel(trGrafana, 0.2), 'good');
  assert.equal(kpiLevel(trGrafana, 0.06), 'warn');
  assert.equal(kpiLevel(trGrafana, 0.05), 'warn');
  assert.equal(kpiLevel(trGrafana, 0.04), 'bad');
  assert.equal(kpiLevel(trGrafana, 0), 'bad');
});

test('TR_GRAFANA is judged on the whole percent shown, like Grafana', () => {
  assert.equal(kpiLevel(trGrafana, 0.0654), 'good');
  assert.equal(kpiLevel(trGrafana, 0.0454), 'warn');
  assert.equal(kpiLevel(trGrafana, 0.0254), 'bad');
});

test('no data has no level', () => {
  assert.equal(kpiLevel(trGrafana, null), null);
});

test('QoS uses the screenshot thresholds on the displayed whole percent', () => {
  const qos = telco.kpis!.find(k => k.key === 'QOS_GRAFANA');
  assert.ok(qos, 'the Telco definition must accept the QoS sent by the robot');
  assert.equal(qos.label, 'QoS');
  for (const value of [0, 0.48, 0.85, 0.854]) assert.equal(kpiLevel(qos, value), 'bad');
  for (const value of [0.86, 0.89, 0.856, 0.894]) assert.equal(kpiLevel(qos, value), 'warn');
  for (const value of [0.90, 0.91, 0.98, 1, 0.896]) assert.equal(kpiLevel(qos, value), 'good');
  assert.equal(kpiLevel(qos, null), null);
});

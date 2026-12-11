import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GaxiosError } from 'gaxios';
import { requestDebordementSheet } from './debordement-sheets-request';

test('a temporary network timeout is retried once and the successful snapshot is returned', async () => {
  let calls = 0;
  const snapshot = [['answered', 'client_raw'], [10, 1]];
  const result = await requestDebordementSheet(async () => {
    if (++calls === 1) throw Object.assign(new Error('private request details'), { code: 'ETIMEDOUT' });
    return snapshot;
  });
  assert.equal(result, snapshot);
  assert.equal(calls, 2);
});

test('a transient Google 503 is retried once; a persistent 503 stays a failure', async () => {
  let calls = 0;
  await assert.rejects(requestDebordementSheet(async () => {
    calls++;
    throw { response: { status: 503, data: { secret: 'not for emails' } } };
  }), /Google Sheets indisponible \(HTTP 503\).*2 tentatives/);
  assert.equal(calls, 2);
});

test('access and credential errors are reported without retrying or leaking request secrets', async () => {
  for (const status of [401, 403, 404]) {
    let calls = 0;
    await assert.rejects(requestDebordementSheet(async () => {
      calls++;
      throw { response: { status, data: { token: 'PRIVATE' } }, message: 'PRIVATE assertion' };
    }), error => {
      assert.ok(error instanceof Error);
      assert.match(error.message, new RegExp(`HTTP ${status}`));
      assert.ok(!error.message.includes('PRIVATE'));
      return true;
    });
    assert.equal(calls, 1);
  }
});

test('unknown errors remain sanitized failures and are not retried', async () => {
  let calls = 0;
  await assert.rejects(requestDebordementSheet(async () => { calls++; throw new Error('PRIVATE KEY request'); }), error => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /lecture Google Sheets impossible/);
    assert.ok(!error.message.includes('PRIVATE'));
    return true;
  });
  assert.equal(calls, 1);
});

test('the outer read deadline is also retried only once and reported without request details', async () => {
  let calls = 0;
  await assert.rejects(requestDebordementSheet(async () => {
    calls++;
    throw Object.assign(new Error('PRIVATE request'), { code: 'DEBORDEMENT_TIMEOUT' });
  }), /délai dépassé après 2 tentatives/);
  assert.equal(calls, 2);
});

test('actual Gaxios-wrapped request and body timeouts recover after one retry', async () => {
  for (const type of ['request-timeout', 'body-timeout']) {
    let calls = 0;
    const value = await requestDebordementSheet(async () => {
      if (++calls === 1) {
        const underlying = Object.assign(new Error('PRIVATE request'), { name: 'FetchError', type });
        throw new GaxiosError('PRIVATE request', { url: 'https://example.test' }, undefined, underlying);
      }
      return [['answered'], [0]];
    });
    assert.deepEqual(value, [['answered'], [0]]);
    assert.equal(calls, 2);
  }
});

test('a cold Google Sheets read (measured at 32.5 s) fits one attempt, and two attempts fit the 120 s proxy limit', async () => {
  const { SHEETS_READ_TIMEOUT_MS, SHEETS_READ_HARD_LIMIT_MS } = await import('./debordement-sheets');
  assert.ok(SHEETS_READ_TIMEOUT_MS >= 40_000, 'one attempt must outlast a cold read of the sheet');
  assert.ok(SHEETS_READ_HARD_LIMIT_MS > SHEETS_READ_TIMEOUT_MS);
  // Two attempts plus the 1 s pause and storage stay under Apache's ProxyPass timeout=120 for the robot's ingest call.
  assert.ok(2 * SHEETS_READ_HARD_LIMIT_MS + 1_000 + 15_000 <= 120_000);
});

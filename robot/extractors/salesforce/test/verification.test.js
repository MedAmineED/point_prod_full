import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEFAULT_VERIFICATION_RETRY, submitVerificationCode } from '../src/auth/salesforce.js';
import { codeReader } from '../src/auth/loginTools.js';

const selectors = { verificationInput: '#emc, input[name=emc], #tc', verificationSubmit: '#save' };

// A verification page that refuses the first `refusals` codes, then lets the sign-in through.
// `reloads` makes the page lose its context that many times while the code is being typed.
function fakePage(refusals, { reloads = 0 } = {}) {
  let submits = 0;
  const calls = { typed: [], cleared: 0, waited: 0 };
  const onVerificationPage = () => submits <= refusals;
  const reload = () => { throw new Error('Protocol error (DOM.describeNode): Cannot find context with specified id'); };
  return {
    calls,
    $: async (sel) => (sel === selectors.verificationInput && onVerificationPage() ? {} : null),
    waitForSelector: async () => { calls.waited++; return {}; },
    // Two forms: evaluate(fn, selector) empties the field, evaluate(fn) reads the page's error text.
    evaluate: async (fn, sel) => {
      if (sel === undefined) return 'Code de vérification non valide';
      if (reloads-- > 0) reload();
      calls.cleared++;
    },
    type: async (sel, text) => { calls.typed.push(text); },
    click: async () => { submits++; },
    waitForNavigation: async () => {},
  };
}

function fakeCodes(...codes) {
  const nots = [];
  const getCode = async ({ not }) => { nots.push(not); return codes[nots.length - 1]; };
  return { getCode, nots };
}

function fakeWait() {
  const waits = [];
  return { wait: async (ms) => { waits.push(ms); }, waits };
}

const retry = { times: 1, delayMs: 10_000 };

test('the shipped policy: two attempts, ten seconds apart, in the code and in config/config.json', async () => {
  assert.deepEqual(DEFAULT_VERIFICATION_RETRY, { times: 1, delayMs: 10_000 });
  const config = JSON.parse(await readFile(new URL('../config/config.json', import.meta.url), 'utf8'));
  assert.deepEqual(config.salesforce.verificationRetry, { times: 1, delayMs: 10000 });
});

test('verification code accepted first time: one attempt, no pause', async () => {
  const page = fakePage(0);
  const { getCode, nots } = fakeCodes('111111');
  const { wait, waits } = fakeWait();
  assert.equal(await submitVerificationCode(page, selectors, getCode, retry, wait), 1);
  assert.deepEqual(page.calls.typed, ['111111']);
  assert.deepEqual(nots, [null]);
  assert.deepEqual(waits, []);
});

test('verification code refused once: a 10s pause, then a fresh code, accepted on the second attempt', async () => {
  const page = fakePage(1);
  const { getCode, nots } = fakeCodes('111111', '222222');
  const { wait, waits } = fakeWait();
  assert.equal(await submitVerificationCode(page, selectors, getCode, retry, wait), 2);
  assert.deepEqual(page.calls.typed, ['111111', '222222']);
  assert.equal(page.calls.cleared, 2, 'the field is emptied before each code');
  assert.deepEqual(nots, [null, '111111'], 'the retry asks for a code other than the refused one');
  assert.deepEqual(waits, [10_000]);
});

test('verification code refused twice: gives up, no third attempt', async () => {
  const page = fakePage(99);
  const { getCode, nots } = fakeCodes('111111', '222222', '333333');
  const { wait, waits } = fakeWait();
  await assert.rejects(
    submitVerificationCode(page, selectors, getCode, retry, wait),
    /salesforce: verification code refused 2 times \(page says: "Code de vérification non valide"\), giving up/,
  );
  assert.equal(page.calls.typed.length, 2);
  assert.equal(nots.length, 2);
  assert.deepEqual(waits, [10_000]);
});

test('codeReader: skips the refused code and waits for the next one', async () => {
  const tokens = [{ value: 111111, time_remaining: 12 }, { value: 222222, time_remaining: 29 }];
  const { wait, waits } = fakeWait();
  const readCode = codeReader(async () => tokens.shift(), { minSecondsRemaining: 5 }, wait);
  assert.equal(await readCode({ not: '111111' }), '222222');
  assert.deepEqual(waits, [13_000]);
});

test('codeReader: returns the current code when it is fresh and not the refused one', async () => {
  const { wait, waits } = fakeWait();
  const readCode = codeReader(async () => ({ value: 654321, time_remaining: 20 }), { minSecondsRemaining: 5 }, wait);
  assert.equal(await readCode({ not: '111111' }), '654321');
  assert.equal(await readCode(), '654321');
  assert.deepEqual(waits, []);
});

test('codeReader: a code about to expire is replaced by the next one', async () => {
  const tokens = [{ value: 111111, time_remaining: 1.2 }, { value: 222222, time_remaining: 30 }];
  const { wait, waits } = fakeWait();
  const readCode = codeReader(async () => tokens.shift(), { minSecondsRemaining: 5 }, wait);
  assert.equal(await readCode(), '222222');
  assert.deepEqual(waits, [2200]);
});

test('the verification page reloads while typing: the same code is typed again on the new page', async () => {
  const page = fakePage(0, { reloads: 1 });
  const { getCode, nots } = fakeCodes('111111');
  const { wait, waits } = fakeWait();
  assert.equal(await submitVerificationCode(page, selectors, getCode, retry, wait), 1);
  assert.deepEqual(page.calls.typed, ['111111'], 'typed once, after the reload');
  assert.equal(page.calls.waited, 2, 'waited for the field before each try');
  assert.deepEqual(nots, [null], 'no new code is asked for a reload');
  assert.deepEqual(waits, [], 'a reload is not a refusal: no 10s pause');
});

test('the verification page keeps reloading: the error is reported, not hidden', async () => {
  const page = fakePage(0, { reloads: 5 });
  const { getCode } = fakeCodes('111111');
  await assert.rejects(submitVerificationCode(page, selectors, getCode, retry, async () => {}), /Cannot find context/);
  assert.deepEqual(page.calls.typed, []);
});

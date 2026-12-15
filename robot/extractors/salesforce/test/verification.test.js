import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEFAULT_VERIFICATION_RETRY, POLL_MS, submitVerificationCode } from '../src/auth/salesforce.js';
import { codeReader } from '../src/auth/loginTools.js';

const selectors = { username: '#username', password: '#password', verificationInput: '#emc, input[name=emc], #tc', verificationSubmit: '#save' };
const config = { appUrl: 'https://papernest.lightning.force.com', selectors };
const VERIFICATION = 'https://papernest.my.salesforce.com/_ui/identity/verification/method/TotpVerificationUi/e?retURL=x';
const CONTENTDOOR = 'https://papernest.file.force.com/secur/contentDoor?startURL=x';
const LOGIN = 'https://papernest.my.salesforce.com/?ec=302&startURL=x';
const APP = 'https://papernest.lightning.force.com/lightning/page/home';

// A verification page that refuses the first `refusals` codes, then lets the sign-in through.
// `reloads` makes the page lose its context that many times while the code is being typed.
function fakePage(refusals, { reloads = 0 } = {}) {
  let submits = 0;
  const calls = { typed: [], cleared: 0, waited: 0 };
  const onVerificationPage = () => submits <= refusals;
  const reload = () => { throw new Error('Protocol error (DOM.describeNode): Cannot find context with specified id'); };
  return {
    calls,
    url: () => (onVerificationPage() ? VERIFICATION : APP),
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
  assert.equal(await submitVerificationCode(page, config, getCode, { retry, wait }), 1);
  assert.deepEqual(page.calls.typed, ['111111']);
  assert.deepEqual(nots, [null]);
  assert.deepEqual(waits, []);
});

test('verification code refused once: a 10s pause, then a fresh code, accepted on the second attempt', async () => {
  const page = fakePage(1);
  const { getCode, nots } = fakeCodes('111111', '222222');
  const { wait, waits } = fakeWait();
  assert.equal(await submitVerificationCode(page, config, getCode, { retry, wait }), 2);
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
    submitVerificationCode(page, config, getCode, { retry, wait }),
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
  assert.equal(await submitVerificationCode(page, config, getCode, { retry, wait }), 1);
  assert.deepEqual(page.calls.typed, ['111111'], 'typed once, after the reload');
  assert.equal(page.calls.waited, 2, 'waited for the field before each try');
  assert.deepEqual(nots, [null], 'no new code is asked for a reload');
  assert.deepEqual(waits, [], 'a reload is not a refusal: no 10s pause');
});

test('the verification page keeps reloading: the error is reported, not hidden', async () => {
  const page = fakePage(0, { reloads: 5 });
  const { getCode } = fakeCodes('111111');
  await assert.rejects(submitVerificationCode(page, config, getCode, { retry, wait: async () => {} }), /Cannot find context/);
  assert.deepEqual(page.calls.typed, []);
});

// A verification page whose submit leads to `frames` ({ url, present, lost }): each poll moves to the next frame;
// `lost` makes the page's context unavailable (Chrome is between two documents).
function pageAfterSubmit(frames, { shown = null } = {}) {
  let index = -1;
  const frame = () => frames[Math.min(index, frames.length - 1)];
  const calls = { typed: [] };
  const page = {
    calls,
    url: () => (index < 0 ? VERIFICATION : frame().url),
    $: async (sel) => {
      if (index < 0) return sel === selectors.verificationInput ? {} : null;
      if (frame().lost) throw new Error('Protocol error (DOM.describeNode): Cannot find context with specified id');
      return (frame().present ?? []).includes(sel) ? {} : null;
    },
    waitForSelector: async () => ({}),
    evaluate: async (fn, sel) => (sel === undefined ? shown : undefined),
    type: async (sel, text) => { calls.typed.push(text); },
    click: async () => { index = 0; },
    waitForNavigation: async () => {},
  };
  const waits = [];
  const wait = async (ms) => { waits.push(ms); index++; };
  return { page, wait, waits };
}

test('an accepted code: the redirects are still replacing the page when it is looked at, so the app is awaited', async () => {
  const { page, wait, waits } = pageAfterSubmit([{ url: CONTENTDOOR, lost: true }, { url: CONTENTDOOR, lost: true }, { url: APP }]);
  const { getCode, nots } = fakeCodes('111111');
  assert.equal(await submitVerificationCode(page, config, getCode, { retry, wait }), 1);
  assert.deepEqual(page.calls.typed, ['111111']);
  assert.deepEqual(nots, [null], 'a lost context is not a refusal: no new code');
  assert.deepEqual(waits, [POLL_MS, POLL_MS], 'two polls while the redirects ran, no 10s pause');
});

test('the login form showing after the code means Salesforce refused the sign-in: reported, no second code', async () => {
  const { page, wait } = pageAfterSubmit([{ url: LOGIN, present: ['#username'] }], { shown: 'Votre session a expiré' });
  const { getCode, nots } = fakeCodes('111111', '222222');
  await assert.rejects(
    submitVerificationCode(page, config, getCode, { retry, wait }),
    /salesforce: sign-in refused after the verification code \(page says: "Votre session a expiré"\) \(stopped at https:\/\/papernest\.my\.salesforce\.com\/\?ec=302&startURL=x\)/,
  );
  assert.equal(nots.length, 1);
});

test('nothing recognized after the code within the time limit: where the sign-in stopped is reported', async () => {
  const { page, wait, waits } = pageAfterSubmit([{ url: 'https://papernest.my.salesforce.com/blank' }]);
  const { getCode } = fakeCodes('111111');
  await assert.rejects(
    submitVerificationCode(page, config, getCode, { retry, timeoutMs: 1000, wait }),
    /salesforce: sign-in did not reach the app \(stopped at https:\/\/papernest\.my\.salesforce\.com\/blank\)/,
  );
  assert.deepEqual(waits, [POLL_MS, POLL_MS]);
});

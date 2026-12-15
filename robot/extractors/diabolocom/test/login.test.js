import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SESSION_SETTLE_MS, loginDiabolocom } from '../src/auth.js';

process.env.TEST_DIABOLOCOM_USERNAME = 'robot';
process.env.TEST_DIABOLOCOM_PASSWORD = 'secret';
const config = {
  baseUrl: 'https://fr10.engage.diabolocom.com',
  loginPath: '/app/login',
  groupsApiPath: '/api/account/groups/list',
  credentialsEnv: { username: 'TEST_DIABOLOCOM_USERNAME', password: 'TEST_DIABOLOCOM_PASSWORD' },
  selectors: { username: '#login', password: '#password', submit: 'button[type=submit]' },
  sessionSettleMs: 1000,
};

// A Diabolocom whose session answers (or not) according to `session()`, and whose login form shows when it does not;
// Typing the credentials and submitting signs in.
function fakeBrowser({ session }) {
  const calls = { goto: [], typed: [], waits: [] };
  const page = {
    url: () => 'https://fr10.engage.diabolocom.com/app/login',
    goto: async (url) => { calls.goto.push(url); },
    evaluate: async () => session(),
    $: async () => (session() ? null : {}),
    type: async (selector) => { calls.typed.push(selector); },
    click: async () => { calls.signedIn = true; },
    setDefaultTimeout() {},
    setDefaultNavigationTimeout() {},
  };
  const wait = async (ms) => { calls.waits.push(ms); };
  return { browser: { newPage: async () => page, defaultTimeoutMs: 2000, manualSignInTimeoutMs: 0 }, calls, wait };
}

test('the settle time is a few seconds: long enough for the app to drop a stale session, short for a pass', () => {
  assert.equal(SESSION_SETTLE_MS, 3000);
});

test('a kept session that still answers once the app has loaded is reused: nothing typed', async () => {
  const { browser, calls, wait } = fakeBrowser({ session: () => true });
  await loginDiabolocom(browser, config, wait);
  assert.deepEqual(calls.goto, ['https://fr10.engage.diabolocom.com/app/login']);
  assert.deepEqual(calls.typed, []);
  assert.deepEqual(calls.waits, [500, 500], 'the session was probed through the settle time');
});

test('a kept session the app drops while loading leads to the normal sign-in', async () => {
  // The session answers the first probe, then the app has dropped it.
  let probes = 0;
  const calls = { signedIn: false };
  const { browser, calls: made, wait } = fakeBrowser({ session: () => ++probes <= 1 || made.signedIn === true });
  Object.assign(calls, made);
  await loginDiabolocom(browser, config, wait);
  assert.equal(made.goto.length, 2, 'the login page is opened again for the sign-in');
  assert.deepEqual(made.typed, ['#login', '#password']);
  assert.deepEqual(made.waits, [500], 'dropped at the first settle probe');
});

test('no kept session: the login form shows and the credentials are typed', async () => {
  const { browser, calls, wait } = fakeBrowser({ session: () => calls.signedIn === true });
  await loginDiabolocom(browser, config, wait);
  assert.deepEqual(calls.goto, ['https://fr10.engage.diabolocom.com/app/login']);
  assert.deepEqual(calls.typed, ['#login', '#password']);
  assert.deepEqual(calls.waits, [], 'no settle time without a session');
});

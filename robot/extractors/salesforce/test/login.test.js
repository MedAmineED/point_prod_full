import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REUSE_WAIT_MS, loginSalesforce } from '../src/auth/salesforce.js';

const config = {
  appUrl: 'https://papernest.lightning.force.com',
  loginUrl: 'https://papernest.my.salesforce.com/',
  credentialsEnv: { username: 'TEST_SF_USERNAME', password: 'TEST_SF_PASSWORD' },
  selectors: { username: '#username', password: '#password', submit: '#Login', verificationInput: '#emc, input[name=emc], #tc', verificationSubmit: '#save' },
};
const HOME = 'https://papernest.lightning.force.com/lightning/page/home';
const BOUNCE = 'https://papernest.my.salesforce.com/visualforce/session?url=https%3A%2F%2Fpapernest.lightning.force.com%2Flightning%2Fpage%2Fhome';
const LOGIN = 'https://papernest.my.salesforce.com/?ec=302&startURL=%2Flightning%2Fpage%2Fhome';

// A browser whose page shows what `state()` says ({ url, present }) ; the sign-in's own polling (real 500ms) moves it on.
function fakeBrowser(state) {
  const calls = { goto: [], typed: [] };
  const page = {
    url: () => state().url,
    goto: async (url) => { calls.goto.push(url); },
    $: async (selector) => ((state().present ?? []).includes(selector) ? {} : null),
    evaluate: async () => null,
    type: async (selector) => { calls.typed.push(selector); },
    setDefaultTimeout() {},
    setDefaultNavigationTimeout() {},
  };
  return { browser: { newPage: async () => page, defaultTimeoutMs: 5000, manualSignInTimeoutMs: 0 }, calls };
}

test('the reuse wait is short: a kept session lands in the app within seconds, a missing one shows the login form at once', () => {
  assert.equal(REUSE_WAIT_MS, 15_000);
});

test('a kept session that bounces through my.salesforce.com before the app is reused: no sign-in', async () => {
  const start = Date.now();
  const { browser, calls } = fakeBrowser(() => ({ url: Date.now() - start > 700 ? HOME : BOUNCE }));
  const page = await loginSalesforce(browser, config, async () => { throw new Error('no code expected'); });
  assert.equal(page.url(), HOME);
  assert.deepEqual(calls.goto, [HOME], 'only the home page was opened');
  assert.deepEqual(calls.typed, [], 'nothing typed: no sign-in');
});

test('no session: the login form shows at once, and a blocked guard stops the sign-in before any credentials', async () => {
  const { browser, calls } = fakeBrowser(() => ({ url: LOGIN, present: ['#username'] }));
  const guard = { file: 'x/.signin-blocked', blocked: async () => ({ at: '2026-12-15T07:45:02.349Z', error: 'boom', url: LOGIN }) };
  await assert.rejects(loginSalesforce(browser, config, async () => '000000', guard), /salesforce: sign-in blocked since 2026-12-15T07:45:02.349Z after a failed attempt \(boom\)/);
  assert.deepEqual(calls.goto, [HOME]);
  assert.deepEqual(calls.typed, []);
});

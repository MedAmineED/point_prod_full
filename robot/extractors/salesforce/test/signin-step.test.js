import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POLL_MS, signInStep, waitForApp } from '../src/auth/salesforce.js';

const config = {
  appUrl: 'https://papernest.lightning.force.com',
  selectors: { username: '#username', password: '#password', verificationInput: '#emc, input[name=emc], #tc', verificationSubmit: '#save' },
};
const LOGIN = 'https://papernest.my.salesforce.com/';
const FRONTDOOR = 'https://papernest.my.salesforce.com/secur/frontdoor.jsp?sid=x';
const VERIFICATION = 'https://papernest.my.salesforce.com/_ui/identity/verification/method/TotpVerificationUi/e?retURL=x';
const APP = 'https://papernest.lightning.force.com/lightning/page/home';

// A page that moves on to the next frame each time the sign-in code waits: { url, present: [selectors], error }.
function scriptedPage(frames) {
  let index = 0;
  const frame = () => frames[Math.min(index, frames.length - 1)];
  const waits = [];
  const page = {
    url: () => frame().url,
    $: async (selector) => ((frame().present ?? []).includes(selector) ? {} : null),
    evaluate: async () => frame().error ?? null,
  };
  const wait = async (ms) => { waits.push(ms); index++; };
  return { page, wait, waits };
}

test('the verification page that shows after an intermediate page is seen, not missed by a single look', async () => {
  const { page, wait, waits } = scriptedPage([{ url: FRONTDOOR }, { url: FRONTDOOR }, { url: VERIFICATION, present: ['#emc, input[name=emc], #tc'] }]);
  assert.equal(await signInStep(page, config, 60_000, wait), 'verification');
  assert.deepEqual(waits, [POLL_MS, POLL_MS]);
});

test('a sign-in that goes straight into the app is seen at once', async () => {
  const { page, wait, waits } = scriptedPage([{ url: APP }]);
  assert.equal(await signInStep(page, config, 60_000, wait), 'app');
  assert.deepEqual(waits, []);
});

test('the login form showing again means the password was refused', async () => {
  const { page, wait } = scriptedPage([{ url: LOGIN, present: ['#password'], error: 'Votre tentative de connexion a échoué' }]);
  assert.equal(await signInStep(page, config, 60_000, wait), 'login');
});

test('nothing recognized within the time limit: null, after the limit in polls', async () => {
  const { page, wait, waits } = scriptedPage([{ url: 'https://papernest.my.salesforce.com/blank' }]);
  assert.equal(await signInStep(page, config, 1000, wait), null);
  assert.deepEqual(waits, [POLL_MS, POLL_MS]);
});

test('waitForApp follows the redirects into the app', async () => {
  const { page, wait, waits } = scriptedPage([{ url: FRONTDOOR }, { url: FRONTDOOR }, { url: APP }]);
  await waitForApp(page, config, 60_000, wait);
  assert.deepEqual(waits, [POLL_MS, POLL_MS]);
});

test('waitForApp reports where the sign-in stopped and what the page says', async () => {
  const { page, wait } = scriptedPage([{ url: VERIFICATION, present: ['#emc, input[name=emc], #tc'], error: 'Code de vérification non valide' }]);
  await assert.rejects(
    waitForApp(page, config, 500, wait),
    /salesforce: sign-in did not reach the app \(stopped at https:\/\/papernest\.my\.salesforce\.com\/_ui\/identity\/verification\/method\/TotpVerificationUi\/e\?retURL=x, page says: "Code de vérification non valide"\)/,
  );
});

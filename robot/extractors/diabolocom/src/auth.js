import { setTimeout as sleep } from 'node:timers/promises';
import { credentials } from '@sales-automation/shared/env';
import { newPage, waitForManualSignIn } from '@sales-automation/shared/browser';
import { log } from '@sales-automation/shared/log';

// How long a kept session is watched while the app loads before it counts as reused: the app may drop
// a session it finds (its websocket token is short-lived) within a second or two of loading.
export const SESSION_SETTLE_MS = 3000;

// Returns a page signed in to Diabolocom. The session check calls a small API endpoint,
// which is more reliable than watching URLs in the single-page app.
export async function loginDiabolocom(browser, config, wait = sleep) {
  const page = await newPage(browser);
  const { selectors } = config;
  const loginUrl = new URL(config.loginPath, config.baseUrl).href;
  const isSignedIn = () =>
    page.evaluate(async (apiPath) => (await fetch(apiPath, { credentials: 'include' })).ok, config.groupsApiPath);
  const showsLoginForm = () => page.$(selectors.username).then(Boolean, () => false);

  await page.goto(loginUrl, { waitUntil: 'domcontentloaded' });

  // With a saved session the app redirects away from the login page while loading, so a single
  // check can land mid-navigation: wait until either the session answers or the login form shows.
  let state = await waitForState(page, browser.defaultTimeoutMs, async () => {
    if (await isSignedIn().catch(() => false)) return 'signed-in';
    if (await showsLoginForm()) return 'login-form';
    return null;
  });
  if (state === 'signed-in') {
    if (await sessionHolds(isSignedIn, config.sessionSettleMs ?? SESSION_SETTLE_MS, wait)) {
      log.info('diabolocom: existing session reused');
      return page;
    }
    log.info('diabolocom: the kept session was dropped while the app loaded, signing in');
    await page.goto(loginUrl, { waitUntil: 'domcontentloaded' });
    state = await waitForState(page, browser.defaultTimeoutMs, async () => ((await showsLoginForm()) ? 'login-form' : null));
  }
  const creds = credentials(config.credentialsEnv);
  if (creds) {
    log.info('diabolocom: signing in');
    await page.type(selectors.username, creds.username);
    await page.type(selectors.password, creds.password);
    await page.click(selectors.submit);
    try {
      await waitForManualSignIn(page, isSignedIn, browser.defaultTimeoutMs);
    } catch {
      // Usually a reCAPTCHA challenge or wrong credentials: let a person finish in the window.
      if (browser.manualSignInTimeoutMs) log.warn('diabolocom: sign-in not completed (reCAPTCHA or wrong credentials?), finish it in the browser window...');
      await waitForManualSignIn(page, isSignedIn, browser.manualSignInTimeoutMs);
    }
  } else {
    log.info('diabolocom: no credentials in .env, sign in yourself in the browser window...');
    await waitForManualSignIn(page, isSignedIn, browser.manualSignInTimeoutMs);
  }
  log.info('diabolocom: signed in');
  return page;
}

// True when the session still answers after settleMs of the app loading, probed every 500ms.
async function sessionHolds(isSignedIn, settleMs, wait) {
  for (let elapsed = 0; elapsed < settleMs; elapsed += 500) {
    await wait(Math.min(500, settleMs - elapsed));
    if (!(await isSignedIn().catch(() => false))) return false;
  }
  return true;
}

async function waitForState(page, timeoutMs, probe) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await probe();
    if (state) return state;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Diabolocom showed neither its login form nor a signed-in session within ${timeoutMs / 1000}s (at ${page.url()})`);
}

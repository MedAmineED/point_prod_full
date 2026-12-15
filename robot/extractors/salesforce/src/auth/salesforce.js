import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { credentials } from '@sales-automation/shared/env';
import { newPage, submitAndWait, waitForManualSignIn } from '@sales-automation/shared/browser';
import { log } from '@sales-automation/shared/log';
import { blockedMessage } from './signinGuard.js';

const isInApp = (page, appUrl) => page.url().startsWith(appUrl) && page.url().includes('/lightning/');

// A refused verification code is tried once more, after a pause, with a fresh code: two attempts in all,
// ten seconds apart. Salesforce tolerates two spaced attempts; a burst of them gets the account blocked.
export const DEFAULT_VERIFICATION_RETRY = { times: 1, delayMs: 10_000 };

// How often the page is looked at while a sign-in step is awaited.
export const POLL_MS = 500;

// How long a session kept from a previous run may take to land in the app: Lightning sends the browser
// through my.salesforce.com (frontdoor, contentDoor) first, a few redirects that take a second or two.
export const REUSE_WAIT_MS = 15_000;

// The message Salesforce shows on its login or verification page when it refuses a sign-in.
async function shownError(page) {
  return page
    .evaluate(() => {
      const nodes = [...document.querySelectorAll('#error, .loginError, .error, [role=alert]')];
      const text = nodes.map((n) => n.innerText?.trim()).find(Boolean);
      return text ? text.replace(/\s+/g, ' ').slice(0, 200) : null;
    })
    .catch(() => null);
}

const has = (page, selector) => page.$(selector).then(Boolean, () => false);

// Puppeteer loses the page while Salesforce reloads it (the verification page reloads once after the
// password is accepted); the step is simply done again on the new document.
const isPageReload = (err) => /Cannot find context|Execution context was destroyed|Node is detached|detached Frame/i.test(err.message);

// Waits for the code field, empties it (a refused code stays in it) and types the code.
async function typeCode(page, selector, code) {
  for (let tries = 1; ; tries++) {
    try {
      await page.waitForSelector(selector, { visible: true });
      await page.evaluate((sel) => { document.querySelector(sel).value = ''; }, selector);
      await page.type(selector, code);
      return;
    } catch (err) {
      if (tries >= 3 || !isPageReload(err)) throw err;
      log.info('salesforce: the verification page reloaded while typing the code, typing it again');
    }
  }
}

// Types a verification code and submits it. When Salesforce refuses the code (expired, already used),
// waits retry.delayMs and tries a fresh one, at most retry.times more times, then gives up: a few
// spaced attempts are tolerated, a burst of them gets the account blocked. Returns the attempts made.
// An accepted code starts a chain of redirects (contentDoor, the session page, then the app) that
// replaces the page several times, so the outcome is watched until it settles (signInStep): a single
// look can fall between two documents and fail with "Cannot find context".
export async function submitVerificationCode(page, config, getCode, { retry = DEFAULT_VERIFICATION_RETRY, timeoutMs = 60_000, wait = sleep } = {}) {
  const { selectors } = config;
  let code = null;
  for (let attempt = 1; ; attempt++) {
    code = await getCode({ not: code });
    await typeCode(page, selectors.verificationInput, code);
    await submitAndWait(page, selectors.verificationSubmit);
    const step = await signInStep(page, config, timeoutMs, wait);
    if (step === 'app') return attempt;
    if (step === null) throw await notInApp(page);

    const shown = await shownError(page);
    const detail = shown ? ` (page says: "${shown}")` : '';
    if (step === 'login') throw new Error(`salesforce: sign-in refused after the verification code${detail} (stopped at ${page.url()})`);
    if (attempt > retry.times) throw new Error(`salesforce: verification code refused ${attempt} times${detail}, giving up`);
    log.warn(`salesforce: verification code refused${detail}, waiting ${retry.delayMs / 1000}s before a new code (retry ${attempt}/${retry.times})`);
    await wait(retry.delayMs);
  }
}

/**
 * Where the sign-in stands after a submit: 'app' (signed in), 'verification' (a code is asked for),
 * 'login' (the login form shows again), or null when none of them showed within timeoutMs. Each of
 * them comes after a navigation of its own, so the page is watched every POLL_MS rather than looked
 * at once: a single look can fall between two navigations and miss the verification page.
 */
export async function signInStep(page, { appUrl, selectors }, timeoutMs, wait = sleep) {
  const polls = Math.ceil(timeoutMs / POLL_MS);
  for (let poll = 0; ; poll++) {
    if (isInApp(page, appUrl)) return 'app';
    if (await has(page, selectors.verificationInput)) return 'verification';
    if ((await has(page, selectors.username)) || (await has(page, selectors.password))) return 'login';
    if (poll >= polls) return null;
    await wait(POLL_MS);
  }
}

async function notInApp(page) {
  const shown = await shownError(page);
  return new Error(`salesforce: sign-in did not reach the app (stopped at ${page.url()}${shown ? `, page says: "${shown}"` : ''})`);
}

/** Waits for the redirects that follow an accepted sign-in to land in the app; throws when they do not. */
export async function waitForApp(page, { appUrl }, timeoutMs, wait = sleep) {
  const polls = Math.ceil(timeoutMs / POLL_MS);
  for (let poll = 0; ; poll++) {
    if (isInApp(page, appUrl)) return;
    if (poll >= polls) throw await notInApp(page);
    await wait(POLL_MS);
  }
}

// The password was sent and the sign-in still failed: keep a screenshot for the diagnosis and
// block every new attempt until a person has looked (see auth/signinGuard.js).
async function failedAttempt(page, guard, err) {
  if (!guard) return;
  const screenshot = path.join(path.dirname(guard.file), 'signin-failed.png');
  await page
    .screenshot({ path: screenshot, fullPage: true })
    .then(() => log.info(`salesforce: screenshot of the failed sign-in -> ${screenshot}`))
    .catch(() => {});
  await guard.block({ error: err.message, url: page.url() }).catch(() => {});
  log.warn(`salesforce: further sign-in attempts are blocked until "npm run unblock" (${guard.file})`);
}

// Returns a page signed in to Salesforce Lightning.
// getCode({ not }) is only called when Salesforce asks for a verification code (`not`: a code it refused).
// guard (auth/signinGuard.js) refuses a new sign-in after a failed one until a person unblocks it.
export async function loginSalesforce(browser, config, getCode, guard = null) {
  const page = await newPage(browser);
  const { selectors } = config;
  const timeoutMs = browser.defaultTimeoutMs;

  await page.goto(`${config.appUrl}/lightning/page/home`, { waitUntil: 'domcontentloaded' });
  // A session kept from a previous run (see shared/browser.js) lands in the app after a bounce through
  // my.salesforce.com: the landing is awaited, briefly, rather than read from a single look; a profile
  // without a session shows the login form at once.
  if ((await signInStep(page, config, REUSE_WAIT_MS)) === 'app') {
    log.info('salesforce: existing session reused');
    return page;
  }

  const block = await guard?.blocked();
  if (block) throw new Error(blockedMessage(block, guard.file));

  if (!(await page.$(selectors.username))) await page.goto(config.loginUrl, { waitUntil: 'domcontentloaded' });
  const creds = credentials(config.credentialsEnv);
  if (!creds) {
    log.info('salesforce: no credentials in .env, sign in yourself in the browser window (code included)...');
    await waitForManualSignIn(page, async () => isInApp(page, config.appUrl), browser.manualSignInTimeoutMs);
    log.info('salesforce: signed in');
    return page;
  }

  log.info('salesforce: signing in');
  await page.type(selectors.username, creds.username);
  // This org uses identifier-first login: the password field only appears after submitting the username.
  if (!(await page.$(selectors.password))) {
    await page.click(selectors.submit);
    await page.waitForSelector(selectors.password, { visible: true });
  }
  await page.type(selectors.password, creds.password);
  try {
    await submitAndWait(page, selectors.passwordSubmit ?? selectors.submit);

    const step = await signInStep(page, config, timeoutMs);
    if (step === 'verification') {
      log.info('salesforce: verification code requested');
      const retry = { ...DEFAULT_VERIFICATION_RETRY, ...config.verificationRetry };
      await submitVerificationCode(page, config, getCode, { retry, timeoutMs });
    } else if (step === 'login') {
      const shown = await shownError(page);
      throw new Error(`salesforce: sign-in refused${shown ? ` (page says: "${shown}")` : ''} (stopped at ${page.url()})`);
    } else if (step === null) {
      throw await notInApp(page);
    }
    await waitForApp(page, config, timeoutMs);
  } catch (err) {
    await failedAttempt(page, guard, err);
    throw err;
  }
  log.info('salesforce: signed in');
  return page;
}

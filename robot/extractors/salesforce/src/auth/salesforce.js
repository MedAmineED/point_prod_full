import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { credentials } from '@sales-automation/shared/env';
import { newPage, submitAndWait, waitForManualSignIn } from '@sales-automation/shared/browser';
import { log } from '@sales-automation/shared/log';
import { blockedMessage } from './signinGuard.js';

const isInApp = (page, appUrl) => page.url().startsWith(appUrl) && page.url().includes('/lightning/');

// How a refused verification code is handled: a pause, then a fresh code, at most `times` more times.
export const DEFAULT_VERIFICATION_RETRY = { times: 2, delayMs: 10_000 };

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
export async function submitVerificationCode(page, selectors, getCode, retry = DEFAULT_VERIFICATION_RETRY, wait = sleep) {
  let code = null;
  for (let attempt = 1; ; attempt++) {
    code = await getCode({ not: code });
    await typeCode(page, selectors.verificationInput, code);
    await submitAndWait(page, selectors.verificationSubmit);
    if (!(await page.$(selectors.verificationInput))) return attempt;

    const shown = await shownError(page);
    const detail = shown ? ` (page says: "${shown}")` : '';
    if (attempt > retry.times) throw new Error(`salesforce: verification code refused ${attempt} times${detail}, giving up`);
    log.warn(`salesforce: verification code refused${detail}, waiting ${retry.delayMs / 1000}s before a new code (retry ${attempt}/${retry.times})`);
    await wait(retry.delayMs);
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

  await page.goto(`${config.appUrl}/lightning/page/home`, { waitUntil: 'domcontentloaded' });
  if (isInApp(page, config.appUrl)) {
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

    if (await page.$(selectors.verificationInput)) {
      log.info('salesforce: verification code requested');
      const retry = { ...DEFAULT_VERIFICATION_RETRY, ...config.verificationRetry };
      await submitVerificationCode(page, selectors, getCode, retry);
    }

    await page.waitForFunction((appUrl) => location.href.startsWith(appUrl), {}, config.appUrl).catch(() => {});
    if (!page.url().startsWith(config.appUrl)) {
      const shown = await shownError(page);
      throw new Error(`salesforce: sign-in did not reach the app (stopped at ${page.url()}${shown ? `, page says: "${shown}"` : ''})`);
    }
  } catch (err) {
    await failedAttempt(page, guard, err);
    throw err;
  }
  log.info('salesforce: signed in');
  return page;
}

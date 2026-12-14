import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { log } from './log.js';

// Chrome keeps a site's persistent cookies (those with an expiry date, like Grafana's) in the profile,
// but drops its session cookies (no expiry date, which Salesforce and Diabolocom use for their sign-in)
// when it exits, whatever its startup settings: every run would start signed out and sign in again,
// consuming a verification code. So the session cookies are saved in this file when the browser closes
// and set again at the next launch; the site then sees its own session back, or an expired one and
// asks for a sign-in as usual. The file holds live session ids: keep the profile folder private.
export const SESSION_COOKIES_FILE = 'session-cookies.json';
export const sessionCookiesFile = (userDataDir) => path.join(userDataDir, SESSION_COOKIES_FILE);

// A persistent profile (userDataDir, relative to rootDir) keeps sessions between runs,
// so sign-ins and verification codes are only needed when a site asks again.
export async function launchBrowser(browserConfig, rootDir) {
  const mode = process.env.CHROME_HEADLESS;
  if (mode !== undefined && mode !== 'true' && mode !== 'false') throw new Error('CHROME_HEADLESS must be true or false');
  const userDataDir = path.resolve(rootDir, browserConfig.userDataDir);
  await markCleanExit(userDataDir);
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || browserConfig.executablePath,
    headless: mode === undefined ? browserConfig.headless : mode === 'true',
    userDataDir,
    defaultViewport: browserConfig.viewport,
    args: ['--lang=fr-FR', '--hide-crash-restore-bubble', '--no-first-run', '--no-default-browser-check'],
  });
  browser.defaultTimeoutMs = browserConfig.timeoutMs;
  // Under the robot nobody is at the window: a failed sign-in must be reported, not waited on.
  browser.manualSignInTimeoutMs = process.env.ROBOT_UNATTENDED ? 0 : browserConfig.manualSignInTimeoutMs;
  browser.sessionCookiesFile = sessionCookiesFile(userDataDir);
  await restoreSessionCookies(browser);
  return browser;
}

// Puppeteer stops Chrome before it records a clean shutdown, so the next launch would show
// "Chrome didn't shut down correctly". Resetting the flag keeps the profile quiet.
async function markCleanExit(userDataDir) {
  const file = path.join(userDataDir, 'Default', 'Preferences');
  const raw = await readFile(file, 'utf8').catch(() => null);
  if (!raw) return;
  const prefs = JSON.parse(raw);
  if (prefs.profile?.exit_type === 'Normal') return;
  prefs.profile = { ...prefs.profile, exit_type: 'Normal', exited_cleanly: true };
  await writeFile(file, JSON.stringify(prefs));
}

// The fields Chrome accepts when a cookie is set (Puppeteer's own fields, such as size, are left out).
const toCookieData = ({ name, value, domain, path: cookiePath, expires, httpOnly, secure, sameSite, sourceScheme, partitionKey }) => ({
  name, value, domain, path: cookiePath, expires, httpOnly, secure,
  ...(sameSite ? { sameSite } : {}),
  ...(sourceScheme ? { sourceScheme } : {}),
  ...(partitionKey ? { partitionKey } : {}),
});

/** Sets the session cookies saved by the previous run, when there are some; returns how many. */
export async function restoreSessionCookies(browser) {
  const raw = await readFile(browser.sessionCookiesFile, 'utf8').catch(() => null);
  if (raw === null) return 0;
  let cookies;
  try {
    cookies = JSON.parse(raw);
  } catch (err) {
    log.warn(`browser: ${browser.sessionCookiesFile} is not readable (${err.message}), starting without the saved session`);
    return 0;
  }
  if (!Array.isArray(cookies) || cookies.length === 0) return 0;
  await browser.setCookie(...cookies.map(toCookieData));
  log.info(`browser: ${cookies.length} session cookies restored from the previous run`);
  return cookies.length;
}

/** Writes the browser's current session cookies (the ones Chrome would drop) for the next run; returns how many. */
export async function saveSessionCookies(browser) {
  const cookies = (await browser.cookies()).filter((cookie) => cookie.session || cookie.expires === -1).map(toCookieData);
  await writeFile(browser.sessionCookiesFile, JSON.stringify(cookies, null, 2));
  log.info(`browser: ${cookies.length} session cookies saved for the next run`);
  return cookies.length;
}

// Saves the session cookies while Chrome can still be asked for them, then closes the tabs and Chrome.
export async function closeBrowser(browser) {
  if (browser.sessionCookiesFile) {
    await saveSessionCookies(browser).catch((err) => log.warn(`browser: session cookies not saved (${err.message}), the previous ones are kept`));
  }
  for (const page of await browser.pages()) await page.close().catch(() => {});
  await browser.close();
}

// Polls until isSignedIn() is true; survives the navigations a sign-in causes.
export async function waitForManualSignIn(page, isSignedIn, timeoutMs) {
  if (timeoutMs === 0) {
    throw new Error(`Sign-in failed (wrong or missing credentials, or a check such as reCAPTCHA) and nobody is at the browser window (stopped at ${page.url()})`);
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isSignedIn().catch(() => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Manual sign-in not completed within ${timeoutMs / 1000}s (stopped at ${page.url()})`);
}

export async function newPage(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(browser.defaultTimeoutMs);
  page.setDefaultNavigationTimeout(browser.defaultTimeoutMs);
  return page;
}

export async function submitAndWait(page, submitSelector) {
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.click(submitSelector)]);
}

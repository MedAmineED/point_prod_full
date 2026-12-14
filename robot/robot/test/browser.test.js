import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { closeBrowser, launchBrowser, waitForManualSignIn } from '@sales-automation/shared/browser';

test('browser mode can be overridden for unattended hosts without changing Windows defaults', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'browser-mode-'));
  const previous = process.env.CHROME_HEADLESS;
  let launched;
  mock.method(puppeteer, 'launch', async options => { launched = options; return {}; });
  t.after(async () => {
    mock.restoreAll();
    if (previous === undefined) delete process.env.CHROME_HEADLESS;
    else process.env.CHROME_HEADLESS = previous;
    await rm(root, { recursive: true, force: true });
  });
  const config = { executablePath: 'test-chrome', userDataDir: 'profile', headless: false, timeoutMs: 1000, manualSignInTimeoutMs: 5000 };
  process.env.CHROME_HEADLESS = 'true';
  await launchBrowser(config, root);
  assert.equal(launched.headless, true);
  process.env.CHROME_HEADLESS = 'false';
  await launchBrowser({ ...config, headless: true }, root);
  assert.equal(launched.headless, false);
  delete process.env.CHROME_HEADLESS;
  await launchBrowser(config, root);
  assert.equal(launched.headless, false);
  process.env.CHROME_HEADLESS = 'invalid';
  await assert.rejects(launchBrowser(config, root), /CHROME_HEADLESS/);
});

test('under the robot nobody is at the window: a failed sign-in is an error at once', async () => {
  const page = { url: () => 'https://example.test/login' };
  await assert.rejects(waitForManualSignIn(page, async () => false, 0), /nobody is at the browser window.*example\.test\/login/);
});

// A cookie as Puppeteer reports it: Chrome's fields plus Puppeteer's own (size, session).
const reported = (over) => ({ name: 'sid', value: 'abc', domain: 'papernest.my.salesforce.com', path: '/', expires: -1, size: 6, httpOnly: true, secure: true, session: true, sameSite: 'None', priority: 'Medium', sourceScheme: 'Secure', ...over });

function fakeChrome({ cookies = async () => [], onSet = () => {} } = {}) {
  return { cookies, setCookie: async (...list) => onSet(list), pages: async () => [], close: async () => {} };
}

test('the session cookies saved when Chrome closes are set again at the next launch', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'browser-cookies-'));
  await mkdir(path.join(root, 'profile'), { recursive: true });
  const set = [];
  const stored = [reported(), reported({ name: 'grafana_session', domain: 'grafana.test', expires: 1_900_000_000, session: false })];
  mock.method(puppeteer, 'launch', async () => fakeChrome({ cookies: async () => stored, onSet: (list) => set.push(...list) }));
  t.after(async () => { mock.restoreAll(); await rm(root, { recursive: true, force: true }); });
  const config = { executablePath: 'test-chrome', userDataDir: 'profile', headless: true, timeoutMs: 1000, manualSignInTimeoutMs: 0 };

  const first = await launchBrowser(config, root);
  assert.deepEqual(set, [], 'nothing to restore on the first run');
  await closeBrowser(first);
  const saved = JSON.parse(await readFile(path.join(root, 'profile', 'session-cookies.json'), 'utf8'));
  assert.deepEqual(saved.map((c) => c.name), ['sid'], 'only the session cookie is saved: Chrome keeps the persistent ones itself');

  await launchBrowser(config, root);
  assert.deepEqual(set, [{ name: 'sid', value: 'abc', domain: 'papernest.my.salesforce.com', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'None', sourceScheme: 'Secure' }]);
});

test('a Chrome that cannot be asked for its cookies still closes, and the previous file is kept', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'browser-cookies-'));
  await mkdir(path.join(root, 'profile'), { recursive: true });
  await writeFile(path.join(root, 'profile', 'session-cookies.json'), JSON.stringify([reported()]));
  let closed = false;
  const chrome = { ...fakeChrome({ cookies: async () => { throw new Error('Target closed'); } }), close: async () => { closed = true; } };
  mock.method(puppeteer, 'launch', async () => chrome);
  t.after(async () => { mock.restoreAll(); await rm(root, { recursive: true, force: true }); });
  const browser = await launchBrowser({ executablePath: 'test-chrome', userDataDir: 'profile', headless: true, timeoutMs: 1000, manualSignInTimeoutMs: 0 }, root);
  await closeBrowser(browser);
  assert.equal(closed, true);
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'profile', 'session-cookies.json'), 'utf8')).map((c) => c.name), ['sid']);
});

test('an unreadable cookies file does not stop the launch: the run starts signed out', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'browser-cookies-'));
  await mkdir(path.join(root, 'profile'), { recursive: true });
  await writeFile(path.join(root, 'profile', 'session-cookies.json'), '{ not json');
  const set = [];
  mock.method(puppeteer, 'launch', async () => fakeChrome({ onSet: (list) => set.push(...list) }));
  t.after(async () => { mock.restoreAll(); await rm(root, { recursive: true, force: true }); });
  await launchBrowser({ executablePath: 'test-chrome', userDataDir: 'profile', headless: true, timeoutMs: 1000, manualSignInTimeoutMs: 0 }, root);
  assert.deepEqual(set, []);
});

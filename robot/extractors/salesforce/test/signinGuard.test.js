import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BLOCK_FILE, blockedMessage, signinGuard } from '../src/auth/signinGuard.js';

test('signinGuard: allows sign-ins, blocks after a failure, unblocks on request', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sf-guard-'));
  try {
    const guard = signinGuard(dir);
    assert.equal(guard.file, path.join(dir, BLOCK_FILE));
    assert.equal(await guard.blocked(), null);

    await guard.block({ error: 'salesforce: sign-in did not reach the app', url: 'https://x/login' });
    const block = await guard.blocked();
    assert.equal(block.error, 'salesforce: sign-in did not reach the app');
    assert.equal(block.url, 'https://x/login');
    assert.ok(Date.parse(block.at) > 0);
    assert.match(blockedMessage(block, guard.file), /sign-in blocked since .*"npm run unblock"/);

    assert.equal(await guard.unblock(), true);
    assert.equal(await guard.blocked(), null);
    assert.equal(await guard.unblock(), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('signinGuard: a hand-written marker still blocks', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sf-guard-'));
  try {
    const guard = signinGuard(dir);
    await writeFile(guard.file, 'stop\n');
    const block = await guard.blocked();
    assert.equal(block.error, 'stop');
    assert.match(blockedMessage(block, guard.file), /^salesforce: sign-in blocked after a failed attempt \(stop\)/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

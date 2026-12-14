import { readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Remembers a failed Salesforce sign-in so that no further attempt is made until a person
// has looked (a wrong password or a broken 2FA code retried every hour would lock the account).
// The marker is a small JSON file in the extractor folder; `npm run unblock` deletes it.
export const BLOCK_FILE = '.signin-blocked';

export function signinGuard(root) {
  const file = path.join(root, BLOCK_FILE);
  return {
    file,
    // The recorded failure ({ at, error, url }) or null when sign-ins are allowed.
    async blocked() {
      const raw = await readFile(file, 'utf8').catch(() => null);
      if (raw === null) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return { at: null, error: raw.trim(), url: null };
      }
    },
    async block({ error, url }) {
      await writeFile(file, JSON.stringify({ at: new Date().toISOString(), error, url }, null, 2));
    },
    async unblock() {
      try {
        await unlink(file);
        return true;
      } catch (err) {
        if (err.code === 'ENOENT') return false;
        throw err;
      }
    },
  };
}

export function blockedMessage(block, file) {
  const since = block.at ? ` since ${block.at}` : '';
  return (
    `salesforce: sign-in blocked${since} after a failed attempt (${block.error}). ` +
    `Check the account, the password and the 2FA code, then run "npm run unblock" in extractors/salesforce ` +
    `(deletes ${file}) to allow sign-ins again`
  );
}

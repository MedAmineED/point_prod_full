import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROUTES } from './audit.interceptor';
import { sanitize } from './audit.service';

test('journaled requests never keep passwords, codes or tokens', () => {
  assert.deepEqual(sanitize({ name: 'A', password: 'x', nested: { newPassword: 'y', apiToken: 'z', ok: 1 }, list: [{ code: '1' }] }), {
    name: 'A', password: '[masqué]', nested: { newPassword: '[masqué]', apiToken: '[masqué]', ok: 1 }, list: [{ code: '[masqué]' }],
  });
});

// Every route that changes something gets a French name in the journal (robot, login and public routes are not journaled).
test('every change route of the controllers has a journal label', () => {
  const root = path.join(__dirname, '..', '..', 'src');
  const files: string[] = [];
  const walk = (dir: string) => readdirSync(dir, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.controller.ts') && files.push(path.join(dir, e.name))));
  walk(root);
  const missing: string[] = [];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const block of source.split(/(?=@Controller\()/).slice(1)) {
      const base = block.match(/^@Controller\((?:'([^']*)')?\)/)?.[1] ?? '';
      for (const [, method, sub] of block.matchAll(/@(Post|Put|Patch|Delete)\((?:'([^']*)')?\)/g)) {
        const route = `${method.toUpperCase()} /${[base, sub].filter(Boolean).join('/')}`;
        if (/^(POST \/auth\/login|POST \/ingest)/.test(route) || route.includes('/public/')) continue;
        if (!ROUTES[route]) missing.push(route);
      }
    }
  }
  assert.deepEqual(missing, []);
});

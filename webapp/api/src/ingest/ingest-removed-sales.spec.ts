import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// A sale an admin removed is a logical deletion: it stays stored, so the robot, which only adds
// sales whose id is not stored yet, never inserts it again. That holds only while the "already
// stored" lookup looks at every stored sale, removed ones included.
test('the robot treats removed sales as already stored and never inserts them again', () => {
  const source = readFileSync(path.join(__dirname, '..', '..', 'src', 'ingest', 'ingest.service.ts'), 'utf8');
  const lookup = source.match(/const known = new Set\(([\s\S]*?)\);/)?.[1];
  assert.ok(lookup, 'the lookup of already stored sales was not found in ingest.service.ts');
  assert.match(lookup, /externalId: \{ in: dto\.sales\.map/);
  assert.doesNotMatch(lookup, /removedAt/, 'filtering on removedAt here would make the robot insert removed sales again');
});

test('the database itself refuses a second sale with the same id in an activity', () => {
  const schema = readFileSync(path.join(__dirname, '..', '..', 'prisma', 'schema.prisma'), 'utf8');
  const sale = schema.match(/model Sale \{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(sale, /@@unique\(\[activityId, externalId\]\)/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSaleFilters, saleFilterWhere } from './sales.controller';

test('no filter leaves the day as it is', () => {
  assert.deepEqual(parseSaleFilters(), { q: null, agent: null, state: 'all' });
  assert.deepEqual(saleFilterWhere(parseSaleFilters(undefined, undefined, undefined)), {});
  assert.deepEqual(saleFilterWhere(parseSaleFilters('   ')), {});
});

test('search, agent and state combine', () => {
  const where = saleFilterWhere(parseSaleFilters(' Engie ', '12', 'removed')) as { AND: Record<string, unknown>[] };
  assert.equal(where.AND.length, 3);
  assert.ok((where.AND[0].OR as unknown[]).some((c) => JSON.stringify(c) === JSON.stringify({ offer: { contains: 'Engie' } })));
  assert.deepEqual(where.AND[1], { agentId: 12 });
  assert.deepEqual(where.AND[2], { removedAt: { not: null } });
});

test('a phone typed in any format finds the stored 0033 number', () => {
  const or = (saleFilterWhere(parseSaleFilters('06 12 34 56 78')) as { AND: { OR: unknown[] }[] }).AND[0].OR;
  assert.deepEqual(or.at(-1), { phone: { contains: '612345678' } });
});

test('invalid values are refused', () => {
  assert.throws(() => parseSaleFilters(undefined, 'abc'), /Invalid agent/);
  assert.throws(() => parseSaleFilters(undefined, undefined, 'gone'), /Invalid state/);
  assert.throws(() => parseSaleFilters(['a', 'b']), /Invalid search/);
});

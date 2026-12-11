import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { runFilters } from './run-filters';

test('run limits default safely and cap large positive integers', () => {
  assert.equal(runFilters({}).take, 30);
  assert.equal(runFilters({ limit: '500' }).take, 200);
  for (const limit of ['-2', '0', '0.1', 'Infinity', '1e2', '', '9007199254740992']) {
    assert.throws(() => runFilters({ limit }), BadRequestException);
  }
});

test('run date ranges accept real leap dates and reject normalized invalid days', () => {
  assert.deepEqual(runFilters({ from: '2024-02-29', to: '2024-02-29' }).where.startedAt, {
    gte: new Date('2024-02-28T23:00:00Z'), lt: new Date('2024-02-29T23:00:00Z'),
  });
  for (const from of ['2025-02-29', '2026-04-31', '06/11/2026', '2026-11-06T00:00:00Z']) {
    assert.throws(() => runFilters({ from }), BadRequestException);
  }
});

test('run days follow the configured time zone across an offset change', () => {
  assert.deepEqual(runFilters({ from: '2026-03-29', to: '2026-03-29' }, 'Europe/Paris').where.startedAt, {
    gte: new Date('2026-03-28T23:00:00Z'), lt: new Date('2026-03-29T22:00:00Z'),
  });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SourceDto } from './ingest.dto';
import { markEmptySources } from './ingest.service';

test('a source that returned no rows counts as failed', () => {
  const [source] = markEmptySources([{ name: 'diabolocom', status: 'success', rows: 0 }]);
  assert.equal(source.status, 'failed');
  assert.equal(source.error, 'Aucune ligne reçue');
});

test('a source with rows, or without a row count, is left as it is', () => {
  const sources: SourceDto[] = [
    { name: 'salesforce', status: 'success', rows: 18 },
    { name: 'grafana', status: 'success' },
  ];
  assert.deepEqual(markEmptySources(sources), sources);
});

test('a source that already failed keeps its own error', () => {
  const sources: SourceDto[] = [{ name: 'grafana', status: 'failed', error: 'Session expirée', rows: 0 }];
  assert.deepEqual(markEmptySources(sources), sources);
});

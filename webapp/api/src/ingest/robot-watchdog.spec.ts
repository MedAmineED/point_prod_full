import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSilent } from './robot-watchdog.service';

const TZ = 'Africa/Tunis'; // UTC+1
const at = (time: string) => new Date(`2026-11-02T${time}:00+01:00`);

test('a run within the last 90 minutes is not silence', () => {
  assert.equal(isSilent(at('14:00'), at('15:00'), TZ), false);
  assert.equal(isSilent(at('14:00'), at('15:30'), TZ), false);
});

test('a missed hourly run during the day is silence', () => {
  assert.equal(isSilent(at('14:00'), at('15:31'), TZ), true);
});

test('no alert before the first run of the morning was due', () => {
  const yesterday = new Date('2026-11-01T20:00:00+01:00');
  assert.equal(isSilent(yesterday, at('09:00'), TZ), false);
  assert.equal(isSilent(yesterday, at('11:00'), TZ), false);
  assert.equal(isSilent(yesterday, at('11:31'), TZ), true);
});

test('the normal end of the day is not silence, but a missed last run is', () => {
  assert.equal(isSilent(at('20:00'), at('21:00'), TZ), false);
  assert.equal(isSilent(at('19:00'), at('20:31'), TZ), true);
  assert.equal(isSilent(at('20:00'), at('23:00'), TZ), false);
});

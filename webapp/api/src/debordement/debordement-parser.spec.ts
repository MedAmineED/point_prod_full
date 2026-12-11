import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDebordement } from './debordement-parser';

const header = ['date_actual', 'first_day_of_week', 'first_queue', 'agent_team', 'assignment_site', 'pp', 'answered', 'client_raw', 'completed', 'agent_eloquant'];
const row = (changes: Record<string, unknown> = {}) => {
  const record: Record<string, unknown> = { date_actual: 46330, first_day_of_week: 46328, first_queue: 'FR_Box_4_Partner', agent_team: 'Conquest Box', assignment_site: 'NCC - Tunis', pp: 6, answered: 6, client_raw: '', completed: '', agent_eloquant: ' Agent_One ', ...changes };
  return header.map(key => record[key]);
};

test('reads verified headers and Google serial dates, and uses answered rather than pp', () => {
  assert.deepEqual(parseDebordement([header, row({pp:9, answered:6, client_raw:2, completed:1})]), [{
    date:'2026-11-04', firstDayOfWeek:'2026-11-02', firstQueue:'FR_Box_4_Partner', agentTeam:'Conquest Box', assignmentSite:'NCC - Tunis',
    pp:9, answered:6, clientRaw:2, completed:1, agentEloquant:'agent_one',
  }]);
});

test('preserves blank optional counts and true zeros without shifting dates', () => {
  const [blank, zero] = parseDebordement([header,row(),row({agent_eloquant:'second_agent',answered:0,client_raw:0,completed:0})]);
  assert.equal(blank.clientRaw,null);
  assert.equal(blank.completed,null);
  assert.equal(zero.answered,0);
  assert.equal(zero.clientRaw,0);
  for (const date of ['05/11/2026','2026-11-05']) assert.equal(parseDebordement([header,row({date_actual:date})])[0].date,'2026-11-05');
});

test('maps reordered headers and preserves spaces inside an Eloquant identifier', () => {
  const [record] = parseDebordement([[...header].reverse(),row({agent_eloquant:' First_Last Name '}).reverse()]);
  assert.equal(record.agentEloquant,'first_last name');
  assert.equal(record.answered,6);
});

test('rejects malformed dates, unsafe counts and missing source identifiers before storage', () => {
  for (const changes of [{date_actual:'31/02/2026'},{date_actual:'bad'},{answered:-1},{answered:1.5},{answered:''},{answered:' '},{client_raw:'invalid'},{agent_eloquant:''},{first_queue:''}]) {
    assert.throws(()=>parseDebordement([header,row(changes)]),/ligne 2/i);
  }
});

test('rejects empty snapshots, missing/duplicate required headers, and duplicate composite source rows', () => {
  for (const values of [[],[header],[header,[]],[['answered'],[3]],[[...header,'answered'],row()]]) assert.throws(()=>parseDebordement(values));
  assert.throws(()=>parseDebordement([header,row(),row()]),/doublon/i);
  assert.equal(parseDebordement([header,row(),row({first_queue:'Another_Queue'})]).length,2);
});

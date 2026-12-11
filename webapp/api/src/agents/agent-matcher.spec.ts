import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentMatcher, displayName } from './agent-matcher';
import { telco } from '../activities/definitions/telco';

const agent = (id: number, fullName: string, email: string | null = null) => ({ id, fullName, email, salesforceName: null });

test('matches Salesforce names with Diabolocom emails in either order, ignoring accents and case', () => {
  const matcher = new AgentMatcher([agent(1, 'Ahmed Bouallegue'), agent(2, 'Séif Eddine Hosni')]);
  assert.equal(matcher.find('Bouallegue.Ahmed@livebyhope.fr')?.id, 1);
  assert.equal(matcher.find('seifeddine.hosni@nrjcallcenter.com')?.id, 2);
  assert.equal(matcher.find('Someone Else'), undefined);
});

test('tolerates small spelling differences on full names, but not on short or ambiguous ones', () => {
  const matcher = new AgentMatcher([agent(1, 'Chedy Tebini', 'chedy.tebini@nrjcallcenter.com'), agent(2, 'Rahma Fatmi'), agent(3, 'Ali Ben'), agent(4, 'Ala Ben')]);
  assert.equal(matcher.find('Chedi Tebiny')?.id, 1);
  assert.equal(matcher.find('Rahma Fatma')?.id, 2);
  assert.equal(matcher.find('Rahma Jarboui'), undefined);
  assert.equal(matcher.find('Alo Ben'), undefined);
});

test('displayName builds a readable name from an email', () => {
  assert.equal(displayName('bouallegue.ahmed@livebyhope.fr'), 'Bouallegue Ahmed');
});

test('telco: cyber sales are counted apart, clients are distinct phones, TR = client / lead', () => {
  const sale = (externalId: string, opportunityName: string, phone: string) => ({
    externalId, opportunityName, phone, ...telco.classifySale({ externalId, opportunityName }),
  });
  const row = telco.computeRow({
    leads: 8,
    sales: [
      sale('a', 'SFR - 1', '0033612345678'),
      sale('b', 'Free - 2', '0612345678'),
      sale('c', 'Cyber - 3', '0033612345678'),
      sale('d', 'SFR - 4', '0033700000000'),
    ],
  });
  assert.deepEqual(row, { lead: 8, vente: 3, client: 2, cyber: 1, tr: 0.25 });
});

test('telco: TR is empty without leads and totals recompute TR from sums', () => {
  assert.equal(telco.computeRow({ leads: 0, sales: [] }).tr, null);
  const totals = telco.computeTotals([
    { lead: 10, vente: 2, client: 2, cyber: 0 },
    { lead: 10, vente: 1, client: 1, cyber: 1 },
  ]);
  assert.deepEqual(totals, { lead: 20, vente: 3, client: 3, cyber: 1, tr: 0.15 });
});

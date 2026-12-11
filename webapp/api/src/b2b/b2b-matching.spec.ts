import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseB2bCalls } from './b2b-calls-parser';
import { b2bRowValues, CallIndex, CallRef, countAgent, idsFromLink, INBOUND_QUEUE, phoneKey, sfId, TRANSFER_QUEUE } from './b2b-matching';
import { b2b } from '../activities/definitions/b2b';

const call = (over: Partial<CallRef>): CallRef => ({ sourceId: 'APP-1', date: '2026-12-11', opportunityId: null, accountId: null, phone: null, transferIn: null, ...over });

test('ids and phones are normalised', () => {
  assert.equal(sfId('006Tn00000ZfRWMIA3'), '006Tn00000ZfRWM');
  assert.equal(sfId('006Tn00000ZfRWM'), '006Tn00000ZfRWM');
  assert.equal(sfId('Vente Dupont'), null);
  assert.equal(phoneKey('0033608568013'), '608568013');
  assert.equal(phoneKey('06 08 56 80 13'), '608568013');
  assert.equal(phoneKey('France 33608568013'), '608568013');
  assert.equal(phoneKey('1234'), null);
});

test('links give the opportunity and the account, also from the ws parameter', () => {
  assert.deepEqual(idsFromLink('https://papernest.lightning.force.com/lightning/r/Account/001W5000009Bb7CIAS/view'), { opportunityId: null, accountId: '001W5000009Bb7C' });
  assert.deepEqual(
    idsFromLink('https://papernest.lightning.force.com/lightning/r/Opportunity/006Tn00000ZfRWMIA3/view?ws=%2Flightning%2Fr%2FAccount%2F001W5000009Bb7CIAS%2Fview'),
    { opportunityId: '006Tn00000ZfRWM', accountId: '001W5000009Bb7C' },
  );
  assert.deepEqual(idsFromLink('/lightning/r/006Tn00000ZfRWMIA3/view'), { opportunityId: '006Tn00000ZfRWM', accountId: null });
  assert.deepEqual(idsFromLink('/lightning/r/Lead/00QTn000005abcdEAA/view'), { opportunityId: null, accountId: null });
});

test('a sale is matched by opportunity, then account, then phone; Transfert IN decides the channel', () => {
  const index = new CallIndex([
    call({ sourceId: 'A', opportunityId: '006Tn00000ZfRWM', transferIn: true }),
    call({ sourceId: 'B', accountId: '001W5000009Bb7C', transferIn: false }),
    call({ sourceId: 'C', phone: '608568013', transferIn: null }),
  ]);
  assert.deepEqual(index.match({ externalId: '006Tn00000ZfRWMIA3', date: '2026-12-11' }), { channel: 'transfer', call: index.match({ externalId: '006Tn00000ZfRWM', date: '2026-12-11' }).call, by: 'opportunity' });
  assert.equal(index.match({ externalId: '006Other0000001', accountId: '001W5000009Bb7CIAS', date: '2026-12-11' }).channel, 'inbound');
  const byPhone = index.match({ externalId: '006Other0000001', phone: '0033608568013', date: '2026-12-11' });
  assert.equal(byPhone.by, 'phone');
  assert.equal(byPhone.channel, 'inbound');
  assert.equal(index.match({ externalId: '006Other0000001', phone: '0611111111', date: '2026-12-11' }).channel, 'unmatched');
});

test('with several calls of the same client, the one closest to the sale wins (latest on a tie)', () => {
  const index = new CallIndex([
    call({ sourceId: 'old', accountId: '001W5000009Bb7C', date: '2026-12-01', transferIn: true }),
    call({ sourceId: 'near', accountId: '001W5000009Bb7C', date: '2026-12-10', transferIn: false }),
    call({ sourceId: 'same-day', accountId: '001W5000009Bb7C', date: '2026-12-12', transferIn: true }),
  ]);
  const sale = { externalId: 'x', accountId: '001W5000009Bb7CIAS', date: '2026-12-11' };
  assert.equal(index.match(sale).call?.sourceId, 'same-day');
  assert.equal(index.match({ ...sale, date: '2026-12-02' }).call?.sourceId, 'old');
});

test('TRs count clients: two sales of one account are one client; unmatched sales count in TR global only', () => {
  const leads = [{ queue: TRANSFER_QUEUE, leads: 4 }, { queue: INBOUND_QUEUE, leads: 10 }, { queue: 'FR_Other', leads: 99 }];
  const sales = [
    { externalId: '1', accountId: '001A00000000001', date: '2026-12-11', channel: 'transfer' as const },
    { externalId: '2', accountId: '001A00000000001', date: '2026-12-11', channel: 'transfer' as const },
    { externalId: '3', phone: '0611111111', date: '2026-12-11', channel: 'inbound' as const },
    { externalId: '4', phone: '0033611111111', date: '2026-12-11', channel: 'inbound' as const },
    { externalId: '5', date: '2026-12-11', channel: 'unmatched' as const },
  ];
  const counts = countAgent(leads, sales);
  assert.deepEqual(counts, { leadTransfert: 4, leadEntrant: 10, clientTransfert: 1, clientEntrant: 1, clientTotal: 3, nonSaisies: 1 });
  const row = b2bRowValues(counts);
  assert.equal(row.leadTotal, 14);
  assert.equal(row.trTransfert, 0.25);
  assert.equal(row.trEntrant, 0.1);
  assert.equal(row.trGlobal, 3 / 14);
  assert.equal(b2bRowValues(countAgent([], [])).trGlobal, null);
});

test('the call log is read by header names and skips blank lines', () => {
  const values = [
    ['ID', 'Date', 'Expert', 'Lien Salesforce du compte', 'Type d\'appel', 'Transfert IN', 'Numéro 1 avec 0033XX'],
    ['APP-000001', '01/12/2026', 'Najd Echerchi', 'https://x.lightning.force.com/lightning/r/Account/001W5000009Bb7CIAS/view', 'Entrant', 'Oui', '0033608568013'],
    ['APP-000002', '02/12/2026', 'Ala Naouali', '', 'Entrant', 'Non', 'https://x.lightning.force.com/lightning/r/Opportunity/006Tn00000ZfRWMIA3/view'],
    ['', '', '', '', '', '', ''],
  ];
  const records = parseB2bCalls(values);
  assert.equal(records.length, 2);
  assert.deepEqual(
    { ...records[0], link: undefined },
    { sourceId: 'APP-000001', date: '2026-12-01', expert: 'Najd Echerchi', link: undefined, opportunityId: null, accountId: '001W5000009Bb7C', phone: '608568013', transferIn: true },
  );
  assert.equal(records[1].opportunityId, '006Tn00000ZfRWM');
  assert.equal(records[1].phone, null);
  assert.equal(records[1].transferIn, false);
  assert.throws(() => parseB2bCalls([['ID', 'Date']]), /colonne « expert »/);
});

test('the B2B table shows the columns asked, ranked by TR global', () => {
  assert.deepEqual(b2b.columns.map((c) => c.label), ['Nom & Prénom', 'Lead total', 'Lead transfert', 'Lead entrant', 'TR transfert', 'TR entrant', 'TR global']);
  assert.equal(b2b.columns.find((c) => c.primary)?.key, 'trGlobal');
  assert.deepEqual(b2b.extensions, ['b2b']);
});

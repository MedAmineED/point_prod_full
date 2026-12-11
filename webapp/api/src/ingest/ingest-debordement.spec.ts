import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IngestService } from './ingest.service';

function fixture(source: any) {
  const events: string[] = [];
  let message: any;
  let persisted: any;
  const activity = {id:1,slug:'telco',name:'Telco'};
  const prisma = {
    activity:{findUnique:async()=>activity},team:{findUnique:async()=>({id:1})},
    $transaction:async()=>{events.push('original-data-stored');return {salesInserted:1,leadsChanged:0,kpisChanged:0,agentsCreated:0,days:['2026-11-05']};},
    ingestionRun:{
      update:async(query:any)=>{persisted=query.data;events.push('run-finalized');return {id:12,startedAt:new Date('2026-11-05T10:00:00Z'),finishedAt:new Date('2026-11-05T10:01:00Z'),host:'robot'};},
      findUnique:async()=>({id:12,status:'RUNNING',activity,startedAt:new Date('2026-11-05T10:00:00Z')}),
    },
  };
  const service = new IngestService(prisma as any,{touchDays:async()=>events.push('original-draft-updated'),afterRun:async()=>undefined} as any,
    {notify:async(value:any)=>{events.push('state-email');message=value;}} as any,{webUrl:'http://example.test'} as any,{} as any,
    {refresh:async()=>{await new Promise(resolve=>setTimeout(resolve,5));events.push('backend-sheets-imported');return source;}} as any,
    {refresh:async()=>null} as any);
  const dto:any={activity:'telco',team:'team',runId:12,sources:[{name:'salesforce',status:'success',rows:1}],sales:[{externalId:'sale-1'}],leads:[]};
  return {service,dto,events,getMessage:()=>message,getPersisted:()=>persisted};
}

test('backend imports Debordement after original storage and before final state email, with the unchanged robot payload', async()=>{
  const source={name:'debordement',status:'success',rows:282};
  const f=fixture(source);
  const original=structuredClone(f.dto);
  const result=await f.service.ingest(f.dto);
  assert.deepEqual(f.events,['original-data-stored','backend-sheets-imported','run-finalized','original-draft-updated','state-email']);
  assert.equal(result.status,'SUCCESS');
  assert.equal(result.salesInserted,1);
  assert.deepEqual(f.dto,original);
  assert.deepEqual(f.getMessage().sources,[original.sources[0],source]);
  assert.deepEqual(f.getPersisted().details.sources,[original.sources[0],source]);
});

test('a Debordement failure reports a partial extraction without losing the existing extraction result', async()=>{
  const f=fixture({name:'debordement',status:'failed',error:'Google Sheets inaccessible'});
  const result=await f.service.ingest(f.dto);
  assert.equal(result.status,'PARTIAL');
  assert.equal(result.salesInserted,1);
  assert.equal(result.salesReceived,1);
  assert.equal(f.getMessage().sources[0].status,'success');
  assert.equal(f.getMessage().sources[1].status,'failed');
  assert.match(f.getPersisted().message,/debordement/);
});

test('a disabled or undeclared extension preserves original source reporting', async()=>{
  const f=fixture(null);
  const result=await f.service.ingest(f.dto);
  assert.equal(result.status,'SUCCESS');
  assert.equal(f.getMessage().sources.length,1);
});

test('failed robot runs also read the backend source before their failure email, without masking the original failure', async()=>{
  const f=fixture({name:'debordement',status:'success',rows:282});
  const result=await f.service.failRun(12,{message:'Toutes les sources ont échoué',sources:[{name:'salesforce',status:'failed',error:'Timeout'}]});
  assert.equal(result.status,'FAILED');
  assert.deepEqual(f.events,['backend-sheets-imported','run-finalized','state-email']);
  assert.equal(f.getMessage().sources.length,2);
  assert.match(f.getPersisted().message,/Toutes les sources/);
});

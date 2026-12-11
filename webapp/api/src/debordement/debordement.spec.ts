import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { SessionUser } from '../auth/auth.decorators';
import { DebordementController } from './debordement.controller';
import { summarizeDebordement } from './debordement.service';

const person = (role: Role): SessionUser => ({id:1,matricule:'EMP-TEST',name:'Test',email:'test@example.test',role,mustChangePassword:false,teamIds:[],activityAccess:[]});

test('totals include unmatched source agents and TR is the ratio of summed raw clients to answered calls', () => {
  const report = summarizeDebordement([
    {sourceAgentEloquant:'a',agentEloquant:'a',answered:3,clientRaw:1},
    {sourceAgentEloquant:'a',agentEloquant:'a',answered:7,clientRaw:2},
    {sourceAgentEloquant:'unmapped',agentEloquant:null,answered:10,clientRaw:1},
    {sourceAgentEloquant:'zero',agentEloquant:null,answered:0,clientRaw:null},
  ],[{id:7,fullName:'Agent A',agentEloquant:'a',team:{name:'Team A'}}]);
  assert.deepEqual(report.totals,{leadsDebordement:20,clientRaw:4,trDebordement:0.2});
  const agent=report.rows.find(r=>r.agentId===7)!;
  assert.equal(agent.leadsDebordement,10);
  assert.equal(agent.clientRaw,3);
  assert.equal(agent.trDebordement,0.3);
  assert.equal(report.rows.find(r=>r.sourceAgentEloquant==='zero')!.trDebordement,null);
  assert.equal(report.unmatchedAgents,2);
});

test('an empty day reports no rate rather than NaN or infinity', () => {
  assert.deepEqual(summarizeDebordement([],[]).totals,{leadsDebordement:0,clientRaw:0,trDebordement:null});
});

test('only ADMIN, OWNER and SUPERADMIN can read metrics, even through a direct controller call', async () => {
  const service={summary:async()=>({totals:{leadsDebordement:12}})};
  const activities={requireAccess:async()=>({id:2,slug:'telco'})};
  const controller=new DebordementController(service as any,activities as any,{timeZone:'Africa/Tunis'} as any);
  for (const role of [Role.ADMIN,Role.OWNER,Role.SUPERADMIN]) assert.deepEqual((await controller.summary('telco','2026-11-05',person(role))).totals,{leadsDebordement:12});
  for (const role of [Role.RESPONSABLE]) await assert.rejects(()=>controller.summary('telco','2026-11-05',person(role)),ForbiddenException);
  await assert.rejects(()=>controller.summary('telco','2026-02-31',person(Role.ADMIN)),BadRequestException);
});

test('ADMIN, OWNER and SUPERADMIN manage mappings; responsables cannot request them', async () => {
  const service={mappings:async()=>({agents:[],sourceIdentifiers:['agent_a']}),setIdentifier:async()=>({id:5,agentEloquant:'agent_a'})};
  const activities={requireAccess:async()=>({id:2,slug:'telco'})};
  const controller=new DebordementController(service as any,activities as any,{} as any);
  for (const role of [Role.ADMIN,Role.OWNER,Role.SUPERADMIN]) {
    assert.deepEqual(await controller.mappings('telco',person(role)),{agents:[],sourceIdentifiers:['agent_a']});
    assert.deepEqual(await controller.assign('telco',5,{agentEloquant:'agent_a'},person(role)),{id:5,agentEloquant:'agent_a'});
  }
  for (const role of [Role.RESPONSABLE]) {
    await assert.rejects(()=>controller.mappings('telco',person(role)),ForbiddenException);
    await assert.rejects(()=>controller.assign('telco',5,{agentEloquant:'agent_a'},person(role)),ForbiddenException);
  }
});

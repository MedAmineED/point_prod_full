import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AgentsController } from './agents.controller';
import { SessionUser } from '../auth/auth.decorators';
import { TeamsController } from '../activities/teams.controller';

const person = (role:Role):SessionUser=>({id:1,matricule:'EMP-TEST',name:'Test',email:'test@example.test',role,mustChangePassword:false,teamIds:[],activityAccess:[]});

test('responsables cannot assign or clear Eloquant through the existing create/edit endpoints', async()=>{
  const controller=new AgentsController({} as any,{
    requireAccess:async()=>({id:1}),agentTeamScope:async()=>undefined,
  } as any,{} as any,{} as any);
  for (const agentEloquant of ['alias',null]) {
    await assert.rejects(()=>controller.create('telco',{fullName:'Agent Test',teamId:1,agentEloquant},person(Role.RESPONSABLE)),ForbiddenException);
    await assert.rejects(()=>controller.update('telco',1,{agentEloquant},person(Role.RESPONSABLE)),ForbiddenException);
  }
});

test('existing agent list/create/edit/delete/restore responses do not reveal Eloquant identifiers to responsables', async()=>{
  const agent={id:7,teamId:2,fullName:'Agent Test',agentEloquant:'restricted_alias',matricule:null,email:null,salesforceName:null,status:'ACTIVE',deletedAt:null};
  const prisma={
    agent:{findMany:async()=>[agent],findFirst:async()=>agent,create:async()=>({...agent,agentEloquant:null}),update:async()=>agent},
    team:{findFirst:async()=>({id:2,activityId:1})},
  };
  const activities={requireAccess:async()=>({id:1}),agentTeamScope:async()=>undefined};
  const controller=new AgentsController(prisma as any,activities as any,{} as any,{} as any);
  const responsible=person(Role.RESPONSABLE);
  const outputs=[
    (await controller.list('telco',undefined,responsible))[0],
    await controller.create('telco',{fullName:'New Test Agent',teamId:2},responsible),
    await controller.update('telco',7,{fullName:'Edited Test Agent'},responsible),
    await controller.remove('telco',7,responsible),
    await controller.restore('telco',7,responsible),
  ];
  for (const result of outputs) {
    assert.equal(Object.hasOwn(result,'agentEloquant'),false);
    assert.equal(result.id,7);
    assert.equal(result.fullName,'Agent Test');
  }
  assert.equal((await controller.list('telco',undefined,person(Role.ADMIN)))[0].agentEloquant,'restricted_alias');
});

test('team-member responses also omit restricted Eloquant identifiers for responsables', async()=>{
  const agent={id:7,teamId:2,fullName:'Agent Test',agentEloquant:'restricted_alias',matricule:'EMP-TEST',deletedAt:null,team:{activity:{id:1,name:'Telco'}}};
  const controller=new TeamsController({
    employee:{findUnique:async()=>({matricule:'EMP-TEST',fullName:'Agent Test',email:null})},
    agent:{findUnique:async()=>agent,findMany:async()=>[],update:async()=>agent},
    team:{findFirst:async()=>({id:1,activityId:1,name:'Target Team'})},
  } as any,{requireAccess:async()=>({id:1}),requirePermission:()=>{}} as any,{backfillSales:async()=>{}} as any);
  const result=await controller.addMember('telco',1,{matricule:'EMP-TEST'},person(Role.RESPONSABLE));
  assert.equal(result.outcome,'moved');
  assert.equal(Object.hasOwn(result.agent,'agentEloquant'),false);
  assert.equal(result.agent.id,7);
});

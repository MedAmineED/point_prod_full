import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { DebordementService } from './debordement.service';
import { DebordementRecord } from './debordement-parser';
import { AgentsController } from '../agents/agents.controller';
import { SessionUser } from '../auth/auth.decorators';

const database = process.env.DEBORDEMENT_TEST_DATABASE_URL;

test('isolated MySQL: snapshots, natural-key mappings, rollback, and existing-data preservation', { skip: !database }, async t => {
  const url = new URL(database!);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || !url.pathname.startsWith('/point_prod_debordement_test')) {
    throw new Error('Refusing integration tests outside an explicitly named localhost disposable database');
  }
  const prisma = new PrismaClient({ datasources: { db: { url: database! } } });
  const activity = await prisma.activity.create({ data: { slug: `debordement-test-${Date.now()}`, name: 'Disposable integration test' } });
  const team = await prisma.team.create({ data: { activityId: activity.id, slug: 'test-team', name: 'Test Team' } });
  const first = await prisma.agent.create({ data: { teamId: team.id, fullName: 'Test Agent One' } });
  const second = await prisma.agent.create({ data: { teamId: team.id, fullName: 'Test Agent Two' } });
  const run = await prisma.ingestionRun.create({ data: { activityId: activity.id, status: 'RUNNING', startedAt: new Date() } });
  const day = new Date('2026-11-05T00:00:00Z');
  const sale = await prisma.sale.create({ data: { activityId: activity.id, agentId: first.id, externalId: 'existing-sale', agentName: first.fullName, opportunityName: 'Original opportunity', saleDate: day } });
  const leads = await prisma.leadStat.create({ data: { activityId: activity.id, agentId: first.id, agentKey: 'old@example.test', date: day, leads: 17 } });
  const publication = await prisma.pointProd.create({ data: { activityId: activity.id, date: day, status: 'PUBLISHED', snapshot: { original: 'immutable-publication' } } });
  const row = (date: string, agentEloquant: string, answered: number, clientRaw: number | null): DebordementRecord => ({ date, agentEloquant, answered, clientRaw, firstDayOfWeek: null, firstQueue: 'Test Queue', agentTeam: 'Test Team', assignmentSite: 'Test Site', pp: answered + 1, completed: null });
  const original = [row('2026-11-05', 'alias_a', 10, 2), row('2026-11-05', 'alias_b', 5, 1), row('2026-11-04', 'alias_a', 6, null)];
  let incoming = original;
  const reader = { read: async () => incoming };
  const service = new DebordementService(prisma as any, reader as any, { debordement: { enabled: true } } as any);
  const where = { activityId: activity.id };
  const captured = new Date('2026-11-04T13:00:00Z');
  try {
    await t.test('unmapped rows are retained, counted, and safe to reimport', async () => {
      await service.importRows(activity.id, run.id, original, captured);
      await service.importRows(activity.id, run.id, original, captured);
      assert.equal(await prisma.debordementData.count({ where }), 3);
      assert.equal(await prisma.debordementData.count({ where: { ...where, agentEloquant: null } }), 3);
      const report = await service.summary(activity.id, '2026-11-05');
      assert.deepEqual(report.totals, { leadsDebordement: 15, clientRaw: 3, trDebordement: 0.2 });
      assert.equal(report.unmatchedAgents, 2);
    });
    await t.test('refreshing represented days replaces totals and preserves absent historical dates', async () => {
      incoming = [row('2026-11-05', 'alias_a', 12, 3), row('2026-11-05', 'alias_b', 0, 0)];
      await service.importRows(activity.id, run.id, incoming, captured);
      assert.equal(await prisma.debordementData.count({ where }), 3);
      assert.deepEqual((await service.summary(activity.id, '2026-11-05')).totals, { leadsDebordement: 12, clientRaw: 3, trDebordement: 0.25 });
      assert.equal((await service.summary(activity.id, '2026-11-04')).totals.leadsDebordement, 6);
    });
    await t.test('manual mappings bind historical source rows through the natural key', async () => {
      assert.deepEqual(await service.setIdentifier(activity.id, first.id, ' Alias_A '), { id: first.id, agentEloquant: 'alias_a' });
      assert.equal(await prisma.debordementData.count({ where: { ...where, agentEloquant: 'alias_a' } }), 2);
      assert.equal((await service.summary(activity.id, '2026-11-05')).rows.find(r => r.sourceAgentEloquant === 'alias_a')!.agentId, first.id);
      await assert.rejects(() => service.setIdentifier(activity.id, second.id, 'alias_a'), BadRequestException);
      assert.equal((await prisma.agent.findUniqueOrThrow({ where: { id: first.id } })).agentEloquant, 'alias_a');
    });
    await t.test('changing/clearing a mapping never renames source keys or transfers old leads to the new alias', async () => {
      await service.setIdentifier(activity.id, first.id, 'alias_b');
      assert.equal(await prisma.debordementData.count({ where: { ...where, sourceAgentEloquant: 'alias_a', agentEloquant: null } }), 2);
      assert.equal(await prisma.debordementData.count({ where: { ...where, sourceAgentEloquant: 'alias_b', agentEloquant: 'alias_b' } }), 1);
      await service.setIdentifier(activity.id, second.id, 'alias_a');
      assert.equal((await service.summary(activity.id, '2026-11-05')).rows.find(r => r.sourceAgentEloquant === 'alias_a')!.agentId, second.id);
      await service.setIdentifier(activity.id, second.id, null);
      assert.equal(await prisma.debordementData.count({ where: { ...where, sourceAgentEloquant: 'alias_a', agentEloquant: null } }), 2);
      assert.deepEqual((await service.summary(activity.id, '2026-11-05')).totals, { leadsDebordement: 12, clientRaw: 3, trDebordement: 0.25 });
    });
    await t.test('empty and failed writes roll back rather than erasing previous data', async () => {
      const before = await prisma.debordementData.findMany({ where, orderBy: { id: 'asc' } });
      await assert.rejects(() => service.importRows(activity.id, run.id, []), BadRequestException);
      incoming = [row('2026-11-05', 'alias_a', 99, 99), row('2026-11-05', 'alias_a', 99, 99)];
      assert.equal((await service.refresh({ id: activity.id, definition: activity.definition }, run.id))?.status, 'failed');
      assert.deepEqual(await prisma.debordementData.findMany({ where, orderBy: { id: 'asc' } }), before);
    });
    await t.test('an older overlapping snapshot cannot overwrite newer totals', async () => {
      await service.importRows(activity.id, run.id, [row('2026-11-05', 'alias_a', 999, 999)], new Date('2026-11-03T10:00:00Z'));
      assert.deepEqual((await service.summary(activity.id, '2026-11-05')).totals, { leadsDebordement: 12, clientRaw: 3, trDebordement: 0.25 });
    });
    await t.test('concurrent structured edits cannot cascade one source identifier into another', async () => {
      await service.importRows(activity.id,run.id,[row('2026-11-05','alias_a',12,3),row('2026-11-05','alias_b',2,1),row('2026-11-05','alias_c',4,1)]);
      await service.setIdentifier(activity.id,first.id,'alias_a');
      let arrivals=0;
      let release!:()=>void;
      const gate=new Promise<void>(resolve=>{release=resolve;});
      const coordinated={
        mappingTransaction: service.mappingTransaction.bind(service),
        assignInTransaction:async(tx:any,...args:any[])=>{
          const proxy=new Proxy(tx,{get(target,key){
            if (key!=='agent') return target[key];
            return new Proxy(target.agent,{get(delegate,method){
              if (method!=='findFirst') return delegate[method];
              return async(query:any)=>{
                const result=await delegate.findFirst(query);
                arrivals++;
                if (arrivals>=2) release();
                await gate;
                return result;
              };
            }});
          }});
          return (service.assignInTransaction as any)(proxy,...args);
        },
      };
      const controller=new AgentsController(prisma as any,{requireAccess:async()=>activity,agentTeamScope:async()=>undefined} as any,{} as any,coordinated as any);
      const admin:SessionUser={id:1,matricule:'TEST-ADMIN',name:'Admin',email:'admin@example.test',role:'ADMIN',mustChangePassword:false,teamIds:[],activityAccess:[]};
      const results=await Promise.allSettled([
        controller.update(activity.slug,first.id,{agentEloquant:'alias_b'},admin),
        controller.update(activity.slug,first.id,{agentEloquant:'alias_c'},admin),
      ]);
      assert.ok(results.some(result=>result.status==='fulfilled'));
      const rows=await prisma.debordementData.findMany({where});
      assert.equal(rows.filter(record=>record.agentEloquant!==null&&record.agentEloquant!==record.sourceAgentEloquant).length,0);
    });
    await t.test('original sales, Diabolocom leads and publication are unchanged', async () => {
      assert.deepEqual(await prisma.sale.findUnique({ where: { id: sale.id } }), sale);
      assert.deepEqual(await prisma.leadStat.findUnique({ where: { id: leads.id } }), leads);
      assert.deepEqual(await prisma.pointProd.findUnique({ where: { id: publication.id } }), publication);
    });
  } finally {
    await prisma.debordementData.deleteMany({ where });
    await prisma.pointProd.deleteMany({ where });
    await prisma.leadStat.deleteMany({ where });
    await prisma.sale.deleteMany({ where });
    await prisma.ingestionRun.deleteMany({ where });
    await prisma.agent.deleteMany({ where: { teamId: team.id } });
    await prisma.team.delete({ where: { id: team.id } });
    await prisma.activity.delete({ where: { id: activity.id } });
    await prisma.$disconnect();
  }
});

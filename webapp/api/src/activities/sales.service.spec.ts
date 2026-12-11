import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { auditContext, AuditDetail, AuditService } from '../audit/audit.service';
import { SessionUser } from '../auth/auth.decorators';
import { ActivitiesService } from './activities.service';
import { SalesService } from './sales.service';

const user = (role: Role): SessionUser => ({ id: 9, matricule: 'EMP-9', role, name: 'Maryem', email: 'm@example.test', mustChangePassword: false, teamIds: [], activityAccess: [] });

function fixture() {
  const sale: any = {
    id: 5, activityId: 1, externalId: 'OPP-5', agentName: 'Arken Trabelsi', agentMatricule: 'EMP-10100', opportunityName: 'papernest - COMP-1',
    saleDate: new Date('2026-11-11T00:00:00Z'), agentId: 1, removedAt: null, removedReason: null, reassignedAt: null, removedById: null,
  };
  const agents = [{ id: 1, fullName: 'Sabrine Berriche', matricule: 'EMP-10100', teamId: 4 }, { id: 2, fullName: 'Zina Labidi', matricule: 'EMP-10087', teamId: 5 }];
  const view = () => ({ ...sale, agent: agents.find((a) => a.id === sale.agentId) ?? null, removedBy: sale.removedById ? { name: 'Maryem' } : null });
  const touched: unknown[] = [];
  const comments: any[] = [];
  const prisma: any = {
    activity: { findUnique: async () => ({ id: 1, slug: 'inbound-energy', name: 'Inbound Energy', definition: 'inbound-energy', active: true }) },
    sale: {
      findFirst: async ({ where }: any) => (where.id === sale.id && where.activityId === 1 ? view() : null),
      update: async ({ data }: any) => { Object.assign(sale, data); return view(); },
    },
    agent: { findFirst: async ({ where }: any) => agents.find((a) => a.id === where.id) ?? null },
    pointProd: { updateMany: async (q: unknown) => { touched.push(q); return { count: 1 }; } },
    saleComment: { create: async ({ data }: any) => { const c = { id: comments.length + 1, text: data.text, createdAt: new Date(), user: { name: 'Maryem' } }; comments.push(c); return c; } },
  };
  const service = new SalesService(prisma, new ActivitiesService(prisma), new AuditService(prisma));
  const journaled = async (fn: () => Promise<unknown>) => {
    const store = { details: [] as AuditDetail[] };
    await auditContext.run(store, fn);
    return store.details;
  };
  return { sale, service, touched, journaled };
}

test('only admins, owners and IT change sales; a removal needs a reason', async () => {
  const { service } = fixture();
  for (const role of [Role.RESPONSABLE]) await assert.rejects(service.remove('inbound-energy', 5, 'doublon', user(role)), ForbiddenException);
  await assert.rejects(service.remove('inbound-energy', 5, '   ', user(Role.ADMIN)), BadRequestException);
  await assert.rejects(service.remove('inbound-energy', 404, 'doublon', user(Role.ADMIN)), NotFoundException);
});

test('a removed sale keeps its record, flags a published day and is journaled with before and after; it can be restored', async () => {
  const { sale, service, touched, journaled } = fixture();
  const [removed] = await journaled(() => service.remove('inbound-energy', 5, 'Doublon de OPP-4', user(Role.ADMIN)));
  assert.ok(sale.removedAt instanceof Date);
  assert.equal(sale.removedReason, 'Doublon de OPP-4');
  assert.equal(touched.length, 1);
  assert.equal(removed.action, 'sale.remove');
  assert.equal(removed.target, 'sale:5');
  assert.equal(removed.date, '2026-11-11');
  assert.match(removed.summary, /papernest - COMP-1.*Sabrine Berriche.*Doublon de OPP-4/);
  assert.deepEqual([(removed.before as any).retirée, (removed.after as any).retirée], [false, true]);
  await assert.rejects(service.remove('inbound-energy', 5, 'encore', user(Role.ADMIN)), BadRequestException);
  const [restored] = await journaled(() => service.restore('inbound-energy', 5, user(Role.ADMIN)));
  assert.equal(sale.removedAt, null);
  assert.match(restored.summary, /remise dans les chiffres.*Doublon de OPP-4/);
});

test('a sale given to another agent takes that agent and matricule; the journal names both agents', async () => {
  const { sale, service, journaled } = fixture();
  const [moved] = await journaled(() => service.reassign('inbound-energy', 5, 2, user(Role.ADMIN)));
  assert.equal(sale.agentId, 2);
  assert.equal(sale.agentMatricule, 'EMP-10087');
  assert.match(moved.summary, /attribuée à Zina Labidi au lieu de Sabrine Berriche/);
  await assert.rejects(service.reassign('inbound-energy', 5, 2, user(Role.ADMIN)), BadRequestException);
  await assert.rejects(service.reassign('inbound-energy', 5, 99, user(Role.ADMIN)), NotFoundException);
});

test('comments are kept with their author and journaled; empty ones are refused', async () => {
  const { service, journaled } = fixture();
  const [entry] = await journaled(() => service.comment('inbound-energy', 5, ' Vérifié avec le client ', user(Role.ADMIN)));
  assert.equal(entry.action, 'sale.comment');
  assert.match(entry.summary, /Vérifié avec le client$/);
  await assert.rejects(service.comment('inbound-energy', 5, ' ', user(Role.ADMIN)), BadRequestException);
});

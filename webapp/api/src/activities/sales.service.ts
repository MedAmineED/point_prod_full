import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Activity, PointProdStatus, Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { SessionUser } from '../auth/auth.decorators';
import { fromDbDate } from '../common/dates';
import { PrismaService } from '../prisma/prisma.service';
import { ActivitiesService } from './activities.service';
import { canManageAnySales, canManageSales, canViewSales } from './permissions';

const saleView = {
  id: true, externalId: true, agentName: true, agentMatricule: true, opportunityName: true, saleDate: true,
  agentId: true, removedAt: true, removedReason: true, reassignedAt: true,
  agent: { select: { id: true, fullName: true, matricule: true } },
  removedBy: { select: { name: true } },
} satisfies Prisma.SaleSelect;

type SaleRecord = Prisma.SaleGetPayload<{ select: typeof saleView }>;

/** A team leader's rights only reach the sales of their teams' agents; undefined scope = the whole activity. */
const inTeams = (scope?: number[]): Prisma.SaleWhereInput => (scope ? { agent: { teamId: { in: scope } } } : {});

/** "Vente « EDF - ENERGY-1 » (Zahra Jlassi, 2026-11-11)" */
const describe = (sale: SaleRecord) => `Vente « ${sale.opportunityName} » (${sale.agent?.fullName ?? sale.agentName}, ${fromDbDate(sale.saleDate)})`;
const snapshot = (sale: SaleRecord) => ({
  vente: sale.externalId, opportunité: sale.opportunityName, jour: fromDbDate(sale.saleDate),
  agent: sale.agent ? { id: sale.agent.id, nom: sale.agent.fullName, matricule: sale.agent.matricule } : null,
  propriétaireSalesforce: sale.agentName, retirée: Boolean(sale.removedAt), raison: sale.removedReason,
});

/**
 * What admins, and the responsables given « Gérer les ventes », may do with a sale the robot stored: take it
 * out of the figures (it stays stored and the robot never brings it back), put it back, give it to another
 * agent, comment on it. Each change is described for the journal with the sale before and after.
 */
@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activities: ActivitiesService,
    private readonly audit: AuditService,
  ) {}

  /** Which teams the user's rights reach in the activity: undefined for all of them. */
  private scopeOf(activity: Activity, user: SessionUser): Promise<number[] | undefined> {
    return user.role === Role.RESPONSABLE ? this.activities.scope(activity, user) : Promise.resolve(undefined);
  }

  private async editable(slug: string, id: number, user: SessionUser) {
    if (!canManageAnySales(user)) throw new ForbiddenException('You cannot change sales');
    const activity = await this.activities.requireAccess(slug, user);
    if (!canManageSales(user, activity.id)) throw new ForbiddenException('You cannot change the sales of this activity');
    const scope = await this.scopeOf(activity, user);
    const sale = await this.prisma.sale.findFirst({ where: { id, activityId: activity.id, ...inTeams(scope) }, select: saleView });
    if (!sale) throw new NotFoundException('Sale not found');
    return { activity, sale, scope };
  }

  /** A published day whose sales changed is flagged, like after a correction. */
  private async touch(activity: Activity, sale: SaleRecord) {
    await this.prisma.pointProd.updateMany({
      where: { activityId: activity.id, date: sale.saleDate, status: PointProdStatus.PUBLISHED },
      data: { changedSincePublish: true },
    });
  }

  async remove(slug: string, id: number, reason: string, user: SessionUser) {
    const { activity, sale } = await this.editable(slug, id, user);
    if (sale.removedAt) throw new BadRequestException('This sale is already removed');
    const text = reason.trim();
    if (!text) throw new BadRequestException('Give the reason for removing the sale');
    const after = await this.prisma.sale.update({ where: { id }, data: { removedAt: new Date(), removedById: user.id, removedReason: text }, select: saleView });
    await this.touch(activity, sale);
    this.audit.describe({
      action: 'sale.remove', activityId: activity.id, target: `sale:${id}`, date: fromDbDate(sale.saleDate),
      summary: `${describe(sale)} retirée des chiffres : ${text}`, before: snapshot(sale), after: snapshot(after),
    });
    return after;
  }

  async restore(slug: string, id: number, user: SessionUser) {
    const { activity, sale } = await this.editable(slug, id, user);
    if (!sale.removedAt) throw new BadRequestException('This sale is not removed');
    const after = await this.prisma.sale.update({ where: { id }, data: { removedAt: null, removedById: null, removedReason: null }, select: saleView });
    await this.touch(activity, sale);
    this.audit.describe({
      action: 'sale.restore', activityId: activity.id, target: `sale:${id}`, date: fromDbDate(sale.saleDate),
      summary: `${describe(sale)} remise dans les chiffres (retirée par ${sale.removedBy?.name ?? '—'} : ${sale.removedReason ?? '—'})`,
      before: snapshot(sale), after: snapshot(after),
    });
    return after;
  }

  async reassign(slug: string, id: number, agentId: number, user: SessionUser) {
    const { activity, sale, scope } = await this.editable(slug, id, user);
    if (sale.agentId === agentId) throw new BadRequestException('The sale already belongs to this agent');
    const agent = await this.prisma.agent.findFirst({ where: { id: agentId, deletedAt: null, team: { activityId: activity.id, ...(scope ? { id: { in: scope } } : {}) } } });
    if (!agent) throw new NotFoundException('Agent not found in this activity');
    const after = await this.prisma.sale.update({
      where: { id },
      data: { agentId: agent.id, agentMatricule: agent.matricule, reassignedAt: new Date() },
      select: saleView,
    });
    await this.touch(activity, sale);
    this.audit.describe({
      action: 'sale.reassign', activityId: activity.id, target: `sale:${id}`, date: fromDbDate(sale.saleDate),
      summary: `${describe(sale)} attribuée à ${agent.fullName} au lieu de ${sale.agent?.fullName ?? sale.agentName}`,
      before: snapshot(sale), after: snapshot(after),
    });
    return after;
  }

  /** Read by whoever reads the activity's sales list; a team leader only reaches the sales of their teams. */
  async comments(slug: string, id: number, user: SessionUser) {
    const activity = await this.activities.requireAccess(slug, user);
    if (!canViewSales(user, activity.id)) throw new ForbiddenException('You cannot view the sales of this activity');
    const sale = await this.prisma.sale.findFirst({ where: { id, activityId: activity.id, ...inTeams(await this.scopeOf(activity, user)) }, select: { id: true } });
    if (!sale) throw new NotFoundException('Sale not found');
    return this.prisma.saleComment.findMany({
      where: { saleId: id }, orderBy: { id: 'asc' },
      select: { id: true, text: true, createdAt: true, user: { select: { name: true } } },
    });
  }

  async comment(slug: string, id: number, text: string, user: SessionUser) {
    const { activity, sale } = await this.editable(slug, id, user);
    const body = text.trim();
    if (!body) throw new BadRequestException('The comment is empty');
    const created = await this.prisma.saleComment.create({
      data: { saleId: id, userId: user.id, text: body },
      select: { id: true, text: true, createdAt: true, user: { select: { name: true } } },
    });
    this.audit.describe({
      action: 'sale.comment', activityId: activity.id, target: `sale:${id}`, date: fromDbDate(sale.saleDate),
      summary: `Commentaire sur ${describe(sale).replace(/^Vente/, 'la vente')} : ${body}`, after: { commentaire: body },
    });
    return created;
  }
}

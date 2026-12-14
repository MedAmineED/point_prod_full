import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { IsInt, IsString, MaxLength } from 'class-validator';
import { Prisma, Role } from '@prisma/client';
import { CurrentUser, Roles, SessionUser } from '../auth/auth.decorators';
import { fromDbDate, todayIn, toDbDate } from '../common/dates';
import { AppConfig } from '../config/app-config';
import { PrismaService } from '../prisma/prisma.service';
import { ActivitiesService } from './activities.service';
import { definitionFor } from './definitions/registry';
import { canManageSales, canViewAnySales, canViewSales } from './permissions';
import { SalesService } from './sales.service';
import { AuditService } from '../audit/audit.service';

class ReasonDto { @IsString() @MaxLength(500) reason: string; }
class AgentDto { @IsInt() agentId: number; }
class CommentDto { @IsString() @MaxLength(2000) text: string; }

export interface SaleFilters { q: string | null; agent: number | null; state: 'all' | 'active' | 'removed' }

/** Query string → filters; anything invalid is refused rather than ignored. */
export function parseSaleFilters(rawSearch?: unknown, rawAgent?: unknown, rawState?: unknown): SaleFilters {
  if (rawSearch !== undefined && typeof rawSearch !== 'string') throw new BadRequestException('Invalid search');
  const q = (rawSearch ?? '').trim().slice(0, 100) || null;
  if (rawAgent !== undefined && (typeof rawAgent !== 'string' || !/^[1-9]\d{0,9}$/.test(rawAgent))) throw new BadRequestException('Invalid agent');
  const state = rawState ?? 'all';
  if (state !== 'all' && state !== 'active' && state !== 'removed') throw new BadRequestException('Invalid state');
  return { q, agent: rawAgent ? Number(rawAgent) : null, state };
}

/** Text search (case and accents ignored by the column collation), agent and state, as a Prisma where. */
export function saleFilterWhere(filters: SaleFilters): Prisma.SaleWhereInput {
  const and: Prisma.SaleWhereInput[] = [];
  if (filters.q) {
    const or: Prisma.SaleWhereInput[] = [
      { agentName: { contains: filters.q } }, { agentMatricule: { contains: filters.q } },
      { agent: { fullName: { contains: filters.q } } }, { opportunityName: { contains: filters.q } },
      { externalId: { contains: filters.q } }, { phone: { contains: filters.q } },
      { offer: { contains: filters.q } }, { provider: { contains: filters.q } },
    ];
    // "06 12 34 56 78" finds "0033612345678": the last 9 digits are compared.
    const digits = filters.q.replace(/\D/g, '');
    if (digits.length >= 6) or.push({ phone: { contains: digits.length > 9 ? digits.slice(-9) : digits.replace(/^0/, '') } });
    and.push({ OR: or });
  }
  if (filters.agent) and.push({ agentId: filters.agent });
  if (filters.state === 'active') and.push({ removedAt: null });
  if (filters.state === 'removed') and.push({ removedAt: { not: null } });
  return and.length ? { AND: and } : {};
}

// Owners read the sales, and so do the responsables given the right in Gestion → Accès (for the teams in their
// scope); admins, and the responsables given « Gérer les ventes », also correct them (sales.service.ts).
@Roles(Role.OWNER, Role.ADMIN, Role.SUPERADMIN, Role.RESPONSABLE)
@Controller('activities/:slug/sales')
export class SalesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activities: ActivitiesService,
    private readonly config: AppConfig,
    private readonly salesService: SalesService = new SalesService(prisma, activities, new AuditService(prisma)),
  ) {}

  @Get()
  async list(
    @Param('slug') slug: string,
    @Query('date') requestedDate: string | undefined,
    @Query('page') requestedPage: string | undefined,
    @CurrentUser() user: SessionUser,
    @Query('q') rawSearch?: string,
    @Query('agent') rawAgent?: string,
    @Query('state') rawState?: string,
  ) {
    if (!canViewAnySales(user)) throw new ForbiddenException('You cannot view individual sales');
    const day = requestedDate ?? todayIn(this.config.timeZone);
    if (typeof day !== 'string') throw new BadRequestException('Invalid date');
    const date = toDbDate(day);
    if (fromDbDate(date) !== day) throw new BadRequestException('Invalid date');
    const rawPage = requestedPage ?? '1';
    const page = Number(rawPage);
    if (typeof rawPage !== 'string' || !/^[1-9]\d*$/.test(rawPage) || !Number.isSafeInteger(page) || page > 1_000_000) {
      throw new BadRequestException('Invalid page');
    }
    const activity = await this.activities.requireAccess(slug, user);
    if (!canViewSales(user, activity.id)) throw new ForbiddenException('You cannot view the sales of this activity');
    // A team leader sees the sales of their teams' agents; a responsable of the whole activity, every sale.
    const scope = user.role === Role.RESPONSABLE ? await this.activities.scope(activity, user) : undefined;
    const definition = definitionFor(activity.definition);
    const pageSize = 50;
    const dayWhere = { activityId: activity.id, saleDate: date, ...(scope ? { agent: { teamId: { in: scope } } } : {}) };
    const filters = parseSaleFilters(rawSearch, rawAgent, rawState);
    const where = { ...dayWhere, ...saleFilterWhere(filters) };
    const [total, removed, sales, dayTotal, dayAgents] = await Promise.all([
      this.prisma.sale.count({ where }),
      this.prisma.sale.count({ where: { ...where, removedAt: { not: null } } }),
      this.prisma.sale.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true, externalId: true, agentName: true, agentMatricule: true, phone: true,
          opportunityName: true, recordType: true, offer: true, provider: true, stage: true,
          saleDate: true, isCyber: true, removedAt: true, removedReason: true, reassignedAt: true,
          removedBy: { select: { name: true } },
          agent: { select: { id: true, fullName: true } },
          _count: { select: { comments: true } },
        },
      }),
      this.prisma.sale.count({ where: dayWhere }),
      // The agent filter lists who has sales that day.
      this.prisma.agent.findMany({ where: { sales: { some: dayWhere } }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }),
    ]);
    const manage = canManageSales(user, activity.id);
    return {
      activity: { slug: activity.slug, name: activity.name }, date: day,
      page, pageSize, total, removed, totalPages: Math.ceil(total / pageSize),
      // The day without the filters, and who the agent filter can pick.
      dayTotal, filters,
      dayAgents: dayAgents.map(({ id, fullName }) => ({ id, fullName })),
      canManage: manage,
      // Who a sale can be given to: the activity's agents, or a team leader's own teams' agents.
      agents: manage
        ? await this.prisma.agent.findMany({ where: { deletedAt: null, team: { activityId: activity.id, ...(scope ? { id: { in: scope } } : {}) } }, select: { id: true, fullName: true, team: { select: { name: true } } }, orderBy: { fullName: 'asc' } })
        : [],
      // The kind of each sale is named by the definition, so the web does not know the activities' rules.
      sales: sales.map(({ _count, removedBy, ...sale }) => ({ ...sale, removedBy: removedBy?.name ?? null, comments: _count?.comments ?? 0, kind: definition.describeSale(sale) })),
    };
  }

  @Post(':id/remove')
  remove(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @Body() body: ReasonDto, @CurrentUser() user: SessionUser) {
    return this.salesService.remove(slug, id, body.reason, user);
  }

  @Post(':id/restore')
  restore(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: SessionUser) {
    return this.salesService.restore(slug, id, user);
  }

  @Post(':id/reassign')
  reassign(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @Body() body: AgentDto, @CurrentUser() user: SessionUser) {
    return this.salesService.reassign(slug, id, body.agentId, user);
  }

  @Get(':id/comments')
  comments(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: SessionUser) {
    if (!canViewAnySales(user)) throw new ForbiddenException('You cannot view individual sales');
    return this.salesService.comments(slug, id, user);
  }

  @Post(':id/comments')
  comment(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @Body() body: CommentDto, @CurrentUser() user: SessionUser) {
    return this.salesService.comment(slug, id, body.text, user);
  }
}

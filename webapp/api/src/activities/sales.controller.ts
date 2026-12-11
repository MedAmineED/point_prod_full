import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { IsInt, IsString, MaxLength } from 'class-validator';
import { Role } from '@prisma/client';
import { CurrentUser, Roles, SessionUser } from '../auth/auth.decorators';
import { fromDbDate, todayIn, toDbDate } from '../common/dates';
import { AppConfig } from '../config/app-config';
import { PrismaService } from '../prisma/prisma.service';
import { ActivitiesService } from './activities.service';
import { definitionFor } from './definitions/registry';
import { canManageSales, canViewSales } from './permissions';
import { SalesService } from './sales.service';
import { AuditService } from '../audit/audit.service';

class ReasonDto { @IsString() @MaxLength(500) reason: string; }
class AgentDto { @IsInt() agentId: number; }
class CommentDto { @IsString() @MaxLength(2000) text: string; }

// Owners read the sales; admins also correct them (sales.service.ts).
@Roles(Role.OWNER, Role.ADMIN, Role.SUPERADMIN)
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
  ) {
    if (!canViewSales(user) && !canManageSales(user)) throw new ForbiddenException('You cannot view individual sales');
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
    const definition = definitionFor(activity.definition);
    const pageSize = 50;
    const where = { activityId: activity.id, saleDate: date };
    const [total, removed, sales] = await Promise.all([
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
    ]);
    const manage = canManageSales(user);
    return {
      activity: { slug: activity.slug, name: activity.name }, date: day,
      page, pageSize, total, removed, totalPages: Math.ceil(total / pageSize),
      canManage: manage,
      // Who a sale can be given to: the activity's agents.
      agents: manage
        ? await this.prisma.agent.findMany({ where: { deletedAt: null, team: { activityId: activity.id } }, select: { id: true, fullName: true, team: { select: { name: true } } }, orderBy: { fullName: 'asc' } })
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
    if (!canViewSales(user) && !canManageSales(user)) throw new ForbiddenException('You cannot view individual sales');
    return this.salesService.comments(slug, id, user);
  }

  @Post(':id/comments')
  comment(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @Body() body: CommentDto, @CurrentUser() user: SessionUser) {
    return this.salesService.comment(slug, id, body.text, user);
  }
}

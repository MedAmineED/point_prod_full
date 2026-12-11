import { BadRequestException, Controller, ForbiddenException, Get, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser, Roles, SessionUser } from '../auth/auth.decorators';
import { PointProdService } from '../point-prod/point-prod.service';
import { PrismaService } from '../prisma/prisma.service';
import { AppConfig } from '../config/app-config';
import { runFilters } from './run-filters';
import { ActivitiesService } from './activities.service';
import { definitionFor } from './definitions/registry';
import { canViewRuns, rightsScope } from './permissions';

@Controller()
export class ActivitiesController {
  constructor(
    private readonly activities: ActivitiesService,
    private readonly pointProd: PointProdService,
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  /** Dashboard: every visible activity with today's point prod summary and a 14-day trend. */
  @Get('activities')
  async overview(@CurrentUser() user: SessionUser) {
    const activities = await this.activities.findAccessible(user);
    const range = this.pointProd.defaultRange();
    return Promise.all(
      activities.map(async (activity) => {
        const [today, trend, agents] = await Promise.all([
          this.pointProd.view(activity.slug, range.to, user),
          this.pointProd.history(activity.slug, range.from, range.to, user),
          this.prisma.agent.count({
            where: { team: { activityId: activity.id }, deletedAt: null, status: 'ACTIVE' },
          }),
        ]);
        return {
          slug: activity.slug,
          name: activity.name,
          description: activity.description,
          definition: activity.definition,
          /** Extensions of its definition, so the web knows which extra pages apply. */
          features: definitionFor(activity.definition).extensions ?? [],
          testMode: activity.testMode,
          agents,
          today: { date: today.date, available: today.available, columns: today.columns, totals: today.totals, kpis: today.kpis, meta: today.meta, top: today.rows.slice(0, 3) },
          trend,
        };
      }),
    );
  }

  /** Teams for choosing where to add agents; a responsable gets those their rights reach. */
  @Roles(Role.ADMIN, Role.OWNER, Role.SUPERADMIN, Role.RESPONSABLE)
  @Get('teams')
  async teams(@CurrentUser() user: SessionUser) {
    const teams = await this.prisma.team.findMany({
      select: { id: true, name: true, slug: true, activityId: true, activity: { select: { slug: true, name: true } } },
      orderBy: [{ activityId: 'asc' }, { name: 'asc' }],
    });
    return teams
      .filter((team) => {
        if (user.role !== Role.RESPONSABLE) return true;
        if (!user.activityAccess.some((a) => a.activityId === team.activityId)) return false;
        const scope = rightsScope(user, teams.filter((t) => t.activityId === team.activityId).map((t) => t.id));
        return !scope || scope.includes(team.id);
      })
      .map(({ activityId: _, ...team }) => team);
  }

  @Roles(Role.ADMIN, Role.SUPERADMIN, Role.OWNER)
  @Get('runs')
  async runs(
    @CurrentUser() user: SessionUser,
    @Query('activity') activity?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('after') after?: string,
  ) {
    if (!canViewRuns(user)) throw new ForbiddenException('You cannot view robot history');
    const filters = runFilters({ activity, limit, status, from, to, after }, this.config.timeZone);
    const where = filters.where;
    if (filters.after) {
      // Resolve the boundary inside the same scope. Never use an unrelated run as a cursor.
      const cursor = await this.prisma.ingestionRun.findFirst({
        where: { ...where, id: filters.after }, select: { id: true, startedAt: true },
      });
      if (!cursor) throw new BadRequestException('Invalid extraction cursor; refresh the history');
      where.OR = [
        { startedAt: { lt: cursor.startedAt } },
        { startedAt: cursor.startedAt, id: { lt: cursor.id } },
      ];
    }
    return this.prisma.ingestionRun.findMany({
      where,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: filters.take,
      include: { activity: { select: { slug: true, name: true } } },
    });
  }
}

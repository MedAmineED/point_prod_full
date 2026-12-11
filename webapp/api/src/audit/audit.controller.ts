import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { Roles } from '../auth/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PAGE_SIZE = 50;

/** The journal of changes, newest first, for those who run the platform. */
@Roles(Role.ADMIN, Role.SUPERADMIN, Role.OWNER)
@Controller('audit')
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(
    @Query('activity') activity?: string,
    @Query('user') user?: string,
    @Query('action') action?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') rawPage = '1',
  ) {
    const page = Number(rawPage);
    if (!/^[1-9]\d{0,5}$/.test(rawPage)) throw new BadRequestException('Invalid page');
    if ((from && !DAY.test(from)) || (to && !DAY.test(to))) throw new BadRequestException('Invalid date');
    if (user && !/^\d+$/.test(user)) throw new BadRequestException('Invalid user');

    const activities = await this.prisma.activity.findMany({ select: { id: true, slug: true, name: true }, orderBy: { id: 'asc' } });
    const activityId = activity ? activities.find((a) => a.slug === activity)?.id ?? -1 : undefined;
    const where: Prisma.AuditLogWhereInput = {
      ...(activityId !== undefined ? { activityId } : {}),
      ...(user ? { userId: Number(user) } : {}),
      ...(action ? { action: { startsWith: action } } : {}),
      // Days are those of the server's clock in the time zone of the database (UTC), inclusive.
      ...(from || to ? { at: { ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}), ...(to ? { lt: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000) } : {}) } } : {}),
    };
    const [total, entries, people] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
      this.prisma.auditLog.findMany({ distinct: ['userId'], select: { userId: true, userName: true }, orderBy: { userName: 'asc' } }),
    ]);
    const nameOf = new Map(activities.map((a) => [a.id, a]));
    return {
      page, pageSize: PAGE_SIZE, total, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      activities: activities.map(({ slug, name }) => ({ slug, name })),
      users: people.filter((p) => p.userId !== null).map((p) => ({ id: p.userId!, name: p.userName })),
      entries: entries.map((e) => ({
        id: e.id, at: e.at, user: { id: e.userId, name: e.userName, role: e.userRole },
        activity: e.activityId ? { slug: nameOf.get(e.activityId)?.slug ?? null, name: nameOf.get(e.activityId)?.name ?? `#${e.activityId}` } : null,
        action: e.action, summary: e.summary, target: e.target, date: e.date ? e.date.toISOString().slice(0, 10) : null,
        method: e.method, path: e.path, outcome: e.outcome, status: e.status, details: e.details,
      })),
    };
  }
}

import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Activity, Role } from '@prisma/client';
import { SessionUser } from '../auth/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { can, Permission, rightsScope } from './permissions';

// Who can see which activity: responsables see those an admin opened to them, other roles see all.
@Injectable()
export class ActivitiesService {
  constructor(private readonly prisma: PrismaService) {}

  findAccessible(user: SessionUser): Promise<Activity[]> {
    return this.prisma.activity.findMany({
      where: {
        active: true,
        ...(user.role === Role.RESPONSABLE ? { id: { in: user.activityAccess.map((a) => a.activityId) } } : {}),
      },
      // Oldest first: the activity the company started with leads the dashboard without being named.
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async requireAccess(slug: string, user: SessionUser): Promise<Activity> {
    const activity = await this.prisma.activity.findUnique({ where: { slug } });
    if (!activity?.active) throw new NotFoundException(`Unknown activity "${slug}"`);
    if (user.role === Role.RESPONSABLE && !user.activityAccess.some((a) => a.activityId === activity.id)) {
      throw new ForbiddenException('This activity is not open to you');
    }
    return activity;
  }

  requirePermission(activity: Activity, user: SessionUser, permission: Permission) {
    if (!can(user, activity.id, permission)) throw new ForbiddenException('You do not have this right on this activity');
  }

  /** Teams a user's rights reach: undefined means all of them. */
  async scope(activity: Activity, user: SessionUser): Promise<number[] | undefined> {
    const teams = await this.prisma.team.findMany({ where: { activityId: activity.id }, select: { id: true } });
    return rightsScope(user, teams.map((t) => t.id));
  }

  async agentTeamScope(activity: Activity, user: SessionUser): Promise<number[] | undefined> {
    this.requirePermission(activity, user, 'canEditAgents');
    return this.scope(activity, user);
  }
}

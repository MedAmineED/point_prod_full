import { BadRequestException, Controller, ForbiddenException, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { ActivitiesService } from '../activities/activities.service';
import { definitionFor } from '../activities/definitions/registry';
import { canViewAnySales, canViewSales } from '../activities/permissions';
import { CurrentUser, Roles, SessionUser } from '../auth/auth.decorators';
import { fromDbDate, todayIn, toDbDate } from '../common/dates';
import { AppConfig } from '../config/app-config';
import { B2bService } from './b2b.service';

// The B2B sales of a day compared with the agents' call log: who can see the sales list sees this page.
@Roles(Role.OWNER, Role.ADMIN, Role.SUPERADMIN, Role.RESPONSABLE)
@Controller('activities/:slug/b2b')
export class B2bController {
  constructor(private readonly b2b: B2bService, private readonly activities: ActivitiesService, private readonly config: AppConfig) {}

  @Get('sales')
  async sales(@Param('slug') slug: string, @Query('date') requested: string | undefined, @CurrentUser() user: SessionUser) {
    if (!canViewAnySales(user)) throw new ForbiddenException('You cannot view individual sales');
    const day = requested ?? todayIn(this.config.timeZone);
    if (typeof day !== 'string' || fromDbDate(toDbDate(day)) !== day) throw new BadRequestException('Invalid date');
    const activity = await this.activities.requireAccess(slug, user);
    if (!canViewSales(user, activity.id)) throw new ForbiddenException('You cannot view the sales of this activity');
    if (!definitionFor(activity.definition).extensions?.includes('b2b')) throw new NotFoundException('Not a B2B activity');
    // A team leader's check covers their teams' agents only, like their sales list.
    const scope = user.role === Role.RESPONSABLE ? await this.activities.scope(activity, user) : undefined;
    return { activity: { slug: activity.slug, name: activity.name }, ...(await this.b2b.day(activity.id, day, scope)) };
  }
}

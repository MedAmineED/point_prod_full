import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, ParseIntPipe, Patch, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ActivitiesService } from '../activities/activities.service';
import { CurrentUser, Roles, SessionUser } from '../auth/auth.decorators';
import { fromDbDate, todayIn, toDbDate } from '../common/dates';
import { AppConfig } from '../config/app-config';
import { DebordementService } from './debordement.service';
import { isAdminRole } from '../activities/permissions';

class IdentifierDto {
  @IsOptional() @IsString() @MaxLength(191) agentEloquant: string | null;
}

@Roles(Role.ADMIN, Role.OWNER, Role.SUPERADMIN)
@Controller('activities/:slug/debordement')
export class DebordementController {
  constructor(private readonly debordement: DebordementService, private readonly activities: ActivitiesService, private readonly config: AppConfig) {}

  @Get()
  @Roles(Role.ADMIN, Role.OWNER, Role.SUPERADMIN)
  async summary(@Param('slug') slug: string, @Query('date') requested: string | undefined, @CurrentUser() user: SessionUser) {
    if (!isAdminRole(user.role)) throw new ForbiddenException('Débordement metrics are restricted to admins');
    const day = requested ?? todayIn(this.config.timeZone);
    if (typeof day !== 'string' || fromDbDate(toDbDate(day)) !== day) throw new BadRequestException('Invalid date');
    const activity = await this.activities.requireAccess(slug, user);
    return this.debordement.summary(activity.id, day);
  }

  @Get('agents')
  async mappings(@Param('slug') slug: string, @CurrentUser() user: SessionUser) {
    this.requireMapping(user);
    const activity = await this.activities.requireAccess(slug, user);
    return this.debordement.mappings(activity.id);
  }

  @Patch('agents/:id')
  async assign(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @Body() body: IdentifierDto, @CurrentUser() user: SessionUser) {
    this.requireMapping(user);
    if (!Object.prototype.hasOwnProperty.call(body, 'agentEloquant')) throw new BadRequestException('agentEloquant is required (null to clear)');
    const activity = await this.activities.requireAccess(slug, user);
    return this.debordement.setIdentifier(activity.id, id, body.agentEloquant);
  }

  private requireMapping(user: SessionUser) {
    if (!isAdminRole(user.role) && user.role !== Role.SUPERADMIN) throw new ForbiddenException('Eloquant mapping is restricted to administrators');
  }
}

import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, Put } from '@nestjs/common';
import { Prisma, PublishMode, Role } from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { Roles } from '../auth/auth.decorators';
import { AppConfig } from '../config/app-config';
import { describePublishing, normalizeTimes, publishingView, storedTimes } from '../point-prod/publish-schedule';
import { PrismaService } from '../prisma/prisma.service';
import { definitionChoices, definitionFor } from './definitions/registry';

class UpdateActivityDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsBoolean() publicEnabled?: boolean;
  @IsOptional() @IsBoolean() testMode?: boolean;
}

class PublishingDto {
  @IsEnum(PublishMode) mode: PublishMode;
  /** "HH:MM" times of the business time zone; required (at least one) for SCHEDULED. */
  @IsOptional() @IsArray() times?: string[];
}

class CreateActivityDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsString() definition: string;
  @IsString() @MinLength(2) @MaxLength(80) firstTeam: string;
}

export const slugify = (name: string, fallback: string) =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || fallback;

// Admins and IT create and maintain activities. Nothing is ever deleted: an activity is archived,
// so its history stays. The slug stays too, because the robot's jobs and public links use it.
@Roles(Role.ADMIN, Role.OWNER, Role.SUPERADMIN)
@Controller('manage/activities')
export class ManageActivitiesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list() {
    const activities = await this.prisma.activity.findMany({
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      include: {
        teams: { select: { _count: { select: { agents: { where: { deletedAt: null } } } } } },
        _count: { select: { users: true, runs: true } },
      },
    });
    return {
      definitions: definitionChoices(),
      activities: activities.map(({ teams, _count, ...activity }) => ({
        ...activity,
        features: definitionFor(activity.definition).extensions ?? [],
        teams: teams.length,
        agents: teams.reduce((n, t) => n + t._count.agents, 0),
        responsables: _count.users,
        runs: _count.runs,
        publishing: publishingView(activity, new Date(), this.config.timeZone),
      })),
    };
  }

  @Post()
  async create(@Body() body: CreateActivityDto) {
    if (!definitionChoices().some((d) => d.key === body.definition)) throw new BadRequestException('Modèle de calcul inconnu');
    const name = body.name.trim();
    const existing = await this.prisma.activity.findMany({ select: { slug: true, name: true } });
    if (existing.some((a) => a.name.toLowerCase() === name.toLowerCase())) throw new BadRequestException('Cette activité existe déjà');
    const base = slugify(name, 'activite');
    let slug = base;
    for (let n = 2; existing.some((a) => a.slug === slug); n++) slug = `${base}-${n}`;
    const firstTeam = body.firstTeam.trim();
    return this.prisma.activity.create({
      data: {
        slug,
        name,
        description: body.description?.trim() || null,
        definition: body.definition,
        teams: { create: { slug: slugify(firstTeam, 'equipe'), name: firstTeam } },
      },
    });
  }

  @Patch(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: UpdateActivityDto) {
    if (!(await this.prisma.activity.findUnique({ where: { id } }))) throw new NotFoundException('Activity not found');
    const name = body.name?.trim();
    if (name && (await this.prisma.activity.findFirst({ where: { name, id: { not: id } } }))) throw new BadRequestException('Cette activité existe déjà');
    return this.prisma.activity.update({
      where: { id },
      data: { ...body, ...(name ? { name } : {}), ...(body.description !== undefined ? { description: body.description.trim() || null } : {}) },
    });
  }

  /** How the activity's point prod is published: by hand, at chosen times, or after each robot run. Admins, owners and IT. */
  @Roles(Role.ADMIN, Role.OWNER, Role.SUPERADMIN)
  @Put(':id/publishing')
  async publishing(@Param('id', ParseIntPipe) id: number, @Body() body: PublishingDto) {
    const activity = await this.prisma.activity.findUnique({ where: { id } });
    if (!activity) throw new NotFoundException('Activity not found');
    const times = body.mode === PublishMode.SCHEDULED ? normalizeTimes(body.times ?? []) : storedTimes(activity.publishTimes);
    if (body.mode === PublishMode.SCHEDULED && !times.length) throw new BadRequestException('Choisissez au moins une heure de publication');
    // The times are kept when switching away from SCHEDULED, so coming back finds them again.
    const updated = await this.prisma.activity.update({ where: { id }, data: { publishMode: body.mode, publishTimes: times.length ? times : Prisma.DbNull } });
    const before = describePublishing(activity.publishMode, storedTimes(activity.publishTimes));
    const after = describePublishing(updated.publishMode, times);
    this.audit.describe({
      action: 'activity.publishing', activityId: id, target: `activity:${id}`,
      summary: `Publication du point prod ${activity.name} : ${before} → ${after}`,
      before: { mode: activity.publishMode, heures: storedTimes(activity.publishTimes) },
      after: { mode: updated.publishMode, heures: times },
    });
    return { ...updated, publishing: publishingView(updated, new Date(), this.config.timeZone) };
  }
}

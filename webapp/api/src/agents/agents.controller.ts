import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { Agent, AgentStatus, Role } from '@prisma/client';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsEmail, IsEnum, IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AgentMatcher, displayName } from './agent-matcher';
import { normalizeMatricule } from '../common/password';
import { EmployeesService } from '../employees/employees.service';
import { CurrentUser, Roles, SessionUser } from '../auth/auth.decorators';
import { ActivitiesService } from '../activities/activities.service';
import { can } from '../activities/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { DebordementService } from '../debordement/debordement.service';
import { visibleAgent } from './agent-view';
import { isAdminRole } from '../activities/permissions';

class AgentDto {
  @IsOptional() @IsString() matricule?: string | null;
  @IsOptional() @IsString() @MinLength(2) fullName?: string;
  @IsOptional() @IsEmail() email?: string | null;
  @IsOptional() @IsString() salesforceName?: string | null;
  @IsOptional() @IsString() @MaxLength(191) agentEloquant?: string | null;
  @IsOptional() @IsEnum(AgentStatus) status?: AgentStatus;
  @IsOptional() @IsInt() teamId?: number;
}

class CreateAgentDto extends AgentDto {
  @IsString() @MinLength(2) declare fullName: string;
  @IsInt() declare teamId: number;
}

class ImportAgentsDto {
  @IsInt() teamId: number;
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @IsString({ each: true }) names: string[];
}

// Agents shown in an activity's point prod. Deletion is logical (deletedAt), so history stays intact.
// Admins manage all of them; a responsable with the right manages those of their teams, or all if they have none.
@Roles(Role.ADMIN, Role.OWNER, Role.SUPERADMIN, Role.RESPONSABLE)
@Controller('activities/:slug/agents')
export class AgentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activities: ActivitiesService,
    private readonly employees: EmployeesService,
    private readonly debordement: DebordementService,
  ) {}

  @Get()
  async list(@Param('slug') slug: string, @Query('deleted') deleted: string | undefined, @CurrentUser() user: SessionUser) {
    const activity = await this.activities.requireAccess(slug, user);
    const scope = await this.activities.agentTeamScope(activity, user);
    const agents = await this.prisma.agent.findMany({
      where: { team: { activityId: activity.id }, ...(scope ? { teamId: { in: scope } } : {}), ...(deleted === 'true' ? {} : { deletedAt: null }) },
      include: { team: { select: { id: true, name: true } }, _count: { select: { sales: true } } },
      orderBy: [{ status: 'asc' }, { fullName: 'asc' }],
    });
    return agents.map(agent => visibleAgent(agent, user));
  }

  @Post()
  async create(@Param('slug') slug: string, @Body() body: CreateAgentDto, @CurrentUser() user: SessionUser) {
    this.requireEloquantRights(body, user);
    const activity = await this.activities.requireAccess(slug, user);
    await this.requireTeam(activity.id, body.teamId, await this.activities.agentTeamScope(activity, user));
    const matricule = await this.checkMatricule(body.matricule);
    const { agentEloquant, ...fields } = body;
    const data = { ...fields, matricule, email: body.email?.toLowerCase() ?? null };
    if (agentEloquant !== undefined) {
      return this.debordement.mappingTransaction(async tx => {
        const agent = await tx.agent.create({ data });
        await this.debordement.assignInTransaction(tx, activity.id, agent.id, agentEloquant);
        return tx.agent.findUniqueOrThrow({ where: { id: agent.id } });
      });
    }
    return visibleAgent(await this.prisma.agent.create({ data }), user);
  }

  /** Adds a team roster: one name per entry; names matching an existing agent (any order, any case) are skipped. */
  @Post('import')
  async import(@Param('slug') slug: string, @Body() body: ImportAgentsDto, @CurrentUser() user: SessionUser) {
    const activity = await this.activities.requireAccess(slug, user);
    await this.requireTeam(activity.id, body.teamId, await this.activities.agentTeamScope(activity, user));
    const matcher = new AgentMatcher<Agent>(await this.prisma.agent.findMany({ where: { team: { activityId: activity.id } } }));
    const created: string[] = [];
    const existing: { name: string; agent: string; hidden: boolean }[] = [];
    for (const raw of body.names.map((n) => n.trim()).filter((n) => n.length >= 2)) {
      const found = matcher.find(raw);
      if (found) {
        existing.push({ name: raw, agent: found.fullName, hidden: found.status !== AgentStatus.ACTIVE || Boolean(found.deletedAt) });
        continue;
      }
      const agent = await this.prisma.agent.create({ data: { teamId: body.teamId, fullName: displayName(raw) } });
      matcher.add(agent);
      created.push(agent.fullName);
    }
    await this.employees.linkAgents();
    return { created, existing };
  }

  @Patch(':id')
  async update(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @Body() body: AgentDto, @CurrentUser() user: SessionUser) {
    this.requireEloquantRights(body, user);
    const activity = await this.activities.requireAccess(slug, user);
    const scope = await this.activities.agentTeamScope(activity, user);
    await this.requireAgent(activity.id, id, scope);
    // Changing an agent's team takes the right to manage teams.
    if (body.teamId && !can(user, activity.id, 'canManageTeams')) throw new ForbiddenException('You cannot move agents between teams');
    if (body.teamId) await this.requireTeam(activity.id, body.teamId);
    const matricule = body.matricule === undefined ? undefined : await this.checkMatricule(body.matricule, id);
    const { agentEloquant, ...fields } = body;
    const data = { ...fields, ...(matricule !== undefined ? { matricule } : {}), ...(body.email ? { email: body.email.toLowerCase() } : {}) };
    if (agentEloquant !== undefined) {
      return this.debordement.mappingTransaction(async tx => {
        await this.debordement.assignInTransaction(tx, activity.id, id, agentEloquant);
        const agent = await tx.agent.update({ where: { id }, data });
        if (matricule) await tx.sale.updateMany({ where: { agentId: id }, data: { agentMatricule: matricule } });
        return agent;
      });
    }
    const agent = await this.prisma.agent.update({
      where: { id },
      data,
    });
    if (matricule) await this.prisma.sale.updateMany({ where: { agentId: id }, data: { agentMatricule: matricule } });
    return visibleAgent(agent, user);
  }

  @Delete(':id')
  async remove(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: SessionUser) {
    const activity = await this.activities.requireAccess(slug, user);
    await this.requireAgent(activity.id, id, await this.activities.agentTeamScope(activity, user));
    return visibleAgent(await this.prisma.agent.update({ where: { id }, data: { deletedAt: new Date() } }), user);
  }

  @Post(':id/restore')
  async restore(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: SessionUser) {
    const activity = await this.activities.requireAccess(slug, user);
    await this.requireAgent(activity.id, id, await this.activities.agentTeamScope(activity, user));
    return visibleAgent(await this.prisma.agent.update({ where: { id }, data: { deletedAt: null } }), user);
  }

  private requireEloquantRights(body: AgentDto, user: SessionUser) {
    if (body.agentEloquant !== undefined && !isAdminRole(user.role) && user.role !== Role.SUPERADMIN) {
      throw new ForbiddenException('Only administrators can set an Eloquant identifier');
    }
  }

  /** Empty clears the matricule; otherwise it must exist in the staff directory and be free. */
  private async checkMatricule(value: string | null | undefined, agentId?: number): Promise<string | null> {
    if (!value?.trim()) return null;
    const matricule = normalizeMatricule(value);
    if (!(await this.prisma.employee.findUnique({ where: { matricule } }))) throw new NotFoundException(`No employee with matricule ${matricule}`);
    const owner = await this.prisma.agent.findUnique({ where: { matricule } });
    if (owner && owner.id !== agentId) throw new BadRequestException(`${matricule} is already used by ${owner.fullName}`);
    return matricule;
  }

  private async requireAgent(activityId: number, id: number, scope?: number[]) {
    const agent = await this.prisma.agent.findFirst({ where: { id, team: { activityId }, ...(scope ? { teamId: { in: scope } } : {}) } });
    if (!agent) throw new NotFoundException('Agent not found in this activity');
    return agent;
  }

  private async requireTeam(activityId: number, teamId: number, scope?: number[]) {
    if (scope && !scope.includes(teamId)) throw new ForbiddenException('This is not one of your teams');
    const team = await this.prisma.team.findFirst({ where: { id: teamId, activityId } });
    if (!team) throw new NotFoundException('Team not found in this activity');
    return team;
  }
}

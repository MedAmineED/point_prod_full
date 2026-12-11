import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { Agent, AgentStatus, Role } from '@prisma/client';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsInt, IsString, Length, MaxLength, MinLength } from 'class-validator';
import { AgentMatcher } from '../agents/agent-matcher';
import { visibleAgent } from '../agents/agent-view';
import { CurrentUser, Roles, SessionUser } from '../auth/auth.decorators';
import { normalizeMatricule } from '../common/password';
import { EmployeesService } from '../employees/employees.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActivitiesService } from './activities.service';
import { slugify } from './manage-activities.controller';

class TeamDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
}

class AddMemberDto {
  @IsString() @Length(3, 32) matricule: string;
}

class RemoveAgentsDto {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @IsInt({ each: true }) agentIds: number[];
}

class MoveAgentsDto {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @IsInt({ each: true }) agentIds: number[];
  @IsInt() teamId: number;
}

// Admins, IT and responsables with the right split an activity into teams and move agents between them. A moved agent keeps
// their history; a published point prod keeps the teams it was published with.
@Roles(Role.ADMIN, Role.OWNER, Role.SUPERADMIN, Role.RESPONSABLE)
@Controller('activities/:slug/teams')
export class TeamsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activities: ActivitiesService,
    private readonly employees: EmployeesService,
  ) {}

  @Get()
  async list(@Param('slug') slug: string, @CurrentUser() user: SessionUser) {
    const activity = await this.manageable(slug, user);
    const teams = await this.prisma.team.findMany({
      where: { activityId: activity.id },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        name: true,
        agents: { where: { deletedAt: null }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, matricule: true, status: true } },
        users: { select: { user: { select: { id: true, name: true } } } },
      },
    });
    return teams.map(({ users, ...team }, i) => ({ ...team, leaders: users.map((u) => u.user), isDefault: i === 0 }));
  }

  /** People of the staff directory to add, and where each of them is now. */
  @Get('candidates')
  async candidates(@Param('slug') slug: string, @Query('q') q: string | undefined, @CurrentUser() user: SessionUser) {
    const activity = await this.manageable(slug, user);
    const search = (q ?? '').trim();
    if (search.length < 2) return [];
    const employees = await this.prisma.employee.findMany({
      where: { OR: [{ matricule: { contains: search } }, { fullName: { contains: search } }, { workName: { contains: search } }] },
      orderBy: { fullName: 'asc' },
      take: 8,
    });
    const agents = await this.prisma.agent.findMany({
      where: { OR: [{ matricule: { in: employees.map((e) => e.matricule) } }, { team: { activityId: activity.id }, matricule: null }] },
      include: { team: { include: { activity: { select: { id: true, name: true } } } } },
    });
    const unlinked = new AgentMatcher(agents.filter((a) => !a.matricule));
    return employees.map((e) => {
      const agent = agents.find((a) => a.matricule === e.matricule) ?? unlinked.find(e.email ?? e.fullName) ?? unlinked.find(e.fullName);
      return {
        matricule: e.matricule,
        name: e.workName ?? e.fullName,
        jobTitle: e.jobTitle,
        current: agent && { teamId: agent.teamId, teamName: agent.team.name, activityName: agent.team.activity.name, sameActivity: agent.team.activity.id === activity.id, removed: Boolean(agent.deletedAt) },
      };
    });
  }

  @Post()
  async create(@Param('slug') slug: string, @Body() body: TeamDto, @CurrentUser() user: SessionUser) {
    const activity = await this.manageable(slug, user);
    const name = body.name.trim();
    const taken = new Set((await this.prisma.team.findMany({ where: { activityId: activity.id }, select: { slug: true, name: true } })).flatMap((t) => [t.slug, t.name.toLowerCase()]));
    if (taken.has(name.toLowerCase())) throw new BadRequestException('Cette équipe existe déjà');
    const base = slugify(name, 'equipe');
    let teamSlug = base;
    for (let n = 2; taken.has(teamSlug); n++) teamSlug = `${base}-${n}`;
    return this.prisma.team.create({ data: { activityId: activity.id, slug: teamSlug, name } });
  }

  /** The slug stays: the robot's configuration refers to it. */
  @Patch(':id')
  async rename(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @Body() body: TeamDto, @CurrentUser() user: SessionUser) {
    const activity = await this.manageable(slug, user);
    await this.requireTeam(activity.id, id);
    return this.prisma.team.update({ where: { id }, data: { name: body.name.trim() } });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: SessionUser) {
    const activity = await this.manageable(slug, user);
    await this.requireTeam(activity.id, id);
    const first = await this.prisma.team.findFirst({ where: { activityId: activity.id }, orderBy: { id: 'asc' } });
    if (first?.id === id) throw new BadRequestException('Cette équipe reçoit les nouveaux agents du robot : elle ne peut pas être supprimée');
    if (await this.prisma.agent.count({ where: { teamId: id, deletedAt: null } })) throw new BadRequestException("Déplacez d'abord les agents de cette équipe");
    await this.prisma.$transaction([
      // Deleted agents keep their history, so they need a team too.
      this.prisma.agent.updateMany({ where: { teamId: id }, data: { teamId: first!.id } }),
      this.prisma.team.delete({ where: { id } }),
    ]);
  }

  /** Adds someone from the staff directory; if they already are an agent of the activity, they come to this team. */
  @Post(':id/members')
  async addMember(@Param('slug') slug: string, @Param('id', ParseIntPipe) id: number, @Body() body: AddMemberDto, @CurrentUser() user: SessionUser) {
    const activity = await this.manageable(slug, user);
    const team = await this.requireTeam(activity.id, id);
    const matricule = normalizeMatricule(body.matricule);
    const employee = await this.prisma.employee.findUnique({ where: { matricule } });
    if (!employee) throw new NotFoundException(`Aucun employé avec le matricule ${matricule}`);
    const name = employee.workName ?? employee.fullName;

    const linked = await this.prisma.agent.findUnique({ where: { matricule }, include: { team: { include: { activity: { select: { id: true, name: true } } } } } });
    if (linked && linked.team.activity.id !== activity.id) throw new BadRequestException(`${name} est déjà dans l'activité ${linked.team.activity.name}`);
    const matcher = new AgentMatcher<Agent>(await this.prisma.agent.findMany({ where: { team: { activityId: activity.id }, matricule: null } }));
    const existing = linked ?? (employee.email ? matcher.find(employee.email) : null) ?? matcher.find(employee.fullName) ?? null;
    if (!existing) {
      const agent = await this.prisma.agent.create({ data: { teamId: id, matricule, fullName: name, email: employee.email?.toLowerCase() ?? null } });
      return { agent: visibleAgent(agent, user), outcome: 'added' };
    }
    if (existing.teamId === id && !existing.deletedAt) throw new BadRequestException(`${existing.fullName} est déjà dans ${team.name}`);
    const outcome = existing.deletedAt ? 'restored' : 'moved';
    // Coming back means showing again, even if the agent had been hidden before leaving.
    const agent = await this.prisma.agent.update({
      where: { id: existing.id },
      data: { teamId: id, matricule, deletedAt: null, ...(existing.deletedAt ? { status: AgentStatus.ACTIVE } : {}) },
    });
    await this.employees.backfillSales(this.prisma, agent.id);
    return { agent: visibleAgent(agent, user), outcome };
  }

  /** Takes agents out of the activity's point prod; their history stays and they can be added again. */
  @Post('remove-agents')
  @HttpCode(200)
  async removeAgents(@Param('slug') slug: string, @Body() body: RemoveAgentsDto, @CurrentUser() user: SessionUser) {
    const activity = await this.manageable(slug, user);
    const { count } = await this.prisma.agent.updateMany({
      where: { id: { in: body.agentIds }, team: { activityId: activity.id }, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    return { removed: count };
  }

  @Post('move-agents')
  @HttpCode(200)
  async move(@Param('slug') slug: string, @Body() body: MoveAgentsDto, @CurrentUser() user: SessionUser) {
    const activity = await this.manageable(slug, user);
    await this.requireTeam(activity.id, body.teamId);
    const { count } = await this.prisma.agent.updateMany({
      where: { id: { in: body.agentIds }, team: { activityId: activity.id }, deletedAt: null },
      data: { teamId: body.teamId },
    });
    return { moved: count };
  }

  private async manageable(slug: string, user: SessionUser) {
    const activity = await this.activities.requireAccess(slug, user);
    this.activities.requirePermission(activity, user, 'canManageTeams');
    return activity;
  }

  private async requireTeam(activityId: number, id: number) {
    const team = await this.prisma.team.findFirst({ where: { id, activityId } });
    if (!team) throw new NotFoundException('Team not found in this activity');
    return team;
  }
}

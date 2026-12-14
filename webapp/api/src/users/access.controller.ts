import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayUnique, IsArray, IsBoolean, IsInt, IsOptional, IsString, Length, ValidateNested } from 'class-validator';
import { Roles } from '../auth/auth.decorators';
import { generatePassword, hashPassword, normalizeMatricule } from '../common/password';
import { PrismaService } from '../prisma/prisma.service';

class ActivityAccessDto {
  @IsInt() activityId: number;
  @IsBoolean() canEditAgents: boolean;
  @IsBoolean() canCorrect: boolean;
  @IsBoolean() canPublish: boolean;
  @IsBoolean() canManageTeams: boolean;
  /** Optional while an older web client may still send the rights without it. */
  @IsOptional() @IsBoolean() canViewSales?: boolean;
  @IsOptional() @IsBoolean() canManageSales?: boolean;
}

class NewResponsableDto {
  @IsString() @Length(3, 32) matricule: string;
}

class AccessDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => ActivityAccessDto) activities: ActivityAccessDto[];
  @IsArray() @ArrayUnique() @IsInt({ each: true }) teamIds: number[];
}

// Admins and IT decide who is responsable of what: the activities each one sees, the teams they lead
// (none means the whole activity) and what they may do there.
@Roles(Role.ADMIN, Role.OWNER, Role.SUPERADMIN)
@Controller('access')
export class AccessController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async overview() {
    const [activities, users] = await Promise.all([
      this.prisma.activity.findMany({
        where: { active: true },
        orderBy: { name: 'asc' },
        select: { id: true, slug: true, name: true, teams: { orderBy: { id: 'asc' }, select: { id: true, name: true } } },
      }),
      this.prisma.user.findMany({
        where: { role: Role.RESPONSABLE },
        orderBy: { name: 'asc' },
        select: {
          id: true, matricule: true, name: true, email: true, active: true,
          teams: { select: { teamId: true } },
          activities: { select: { activityId: true, canEditAgents: true, canCorrect: true, canPublish: true, canManageTeams: true, canViewSales: true, canManageSales: true } },
        },
      }),
    ]);
    return { activities, users: users.map(({ teams, ...user }) => ({ ...user, teamIds: teams.map((t) => t.teamId) })) };
  }

  /** Opens an account from the staff directory; the temporary password is only returned here. */
  @Post('responsables')
  async addResponsable(@Body() body: NewResponsableDto) {
    const matricule = normalizeMatricule(body.matricule);
    const employee = await this.prisma.employee.findUnique({ where: { matricule } });
    if (!employee) throw new NotFoundException(`Aucun employé avec le matricule ${matricule}`);
    if (!employee.email) throw new BadRequestException(`${employee.fullName} n'a pas d'email dans l'annuaire`);
    if (await this.prisma.user.findFirst({ where: { OR: [{ matricule }, { email: employee.email.toLowerCase() }] } })) {
      throw new BadRequestException(`${employee.workName ?? employee.fullName} a déjà un compte`);
    }
    const password = generatePassword();
    const user = await this.prisma.user.create({
      data: {
        matricule,
        name: employee.workName ?? employee.fullName,
        email: employee.email.toLowerCase(),
        role: Role.RESPONSABLE,
        passwordHash: await hashPassword(password),
        mustChangePassword: true,
      },
      select: { id: true, name: true, matricule: true },
    });
    return { user, password };
  }

  @Put(':userId')
  async update(@Param('userId', ParseIntPipe) userId: number, @Body() body: AccessDto) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, role: Role.RESPONSABLE } });
    if (!user) throw new NotFoundException('Responsable not found');

    const activityIds = body.activities.map((a) => a.activityId);
    if (new Set(activityIds).size !== activityIds.length) throw new BadRequestException('An activity is listed twice');
    if ((await this.prisma.activity.count({ where: { id: { in: activityIds } } })) !== activityIds.length) throw new BadRequestException('Unknown activity');
    // A team only makes sense inside an activity the responsable can see.
    const teams = await this.prisma.team.count({ where: { id: { in: body.teamIds }, activityId: { in: activityIds } } });
    if (teams !== body.teamIds.length) throw new BadRequestException('A team does not belong to the activities given');

    await this.prisma.$transaction([
      this.prisma.userActivity.deleteMany({ where: { userId } }),
      this.prisma.userActivity.createMany({ data: body.activities.map(({ canViewSales = false, canManageSales = false, ...a }) => ({ userId, canViewSales, canManageSales, ...a })) }),
      this.prisma.userTeam.deleteMany({ where: { userId } }),
      this.prisma.userTeam.createMany({ data: body.teamIds.map((teamId) => ({ userId, teamId })) }),
    ]);
    return { userId };
  }
}

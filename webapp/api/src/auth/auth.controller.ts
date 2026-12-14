import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { IsString, Length, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import { AppConfig } from '../config/app-config';
import { canViewDrafts, canViewJournal, canViewRuns, isAdminRole, isOwner, permissionsIn } from '../activities/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { AllowPendingPassword, CurrentUser, Public, SessionUser } from './auth.decorators';
import { AuthService } from './auth.service';

class LoginDto {
  @IsString() @Length(3, 32) matricule: string;
  @IsString() @Length(1, 128) password: string;
}

class ChangePasswordDto {
  @IsString() @MaxLength(128) currentPassword: string;
  @IsString() @MaxLength(128) newPassword: string;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { token, user } = await this.auth.login(body.matricule, body.password, req.ip ?? 'unknown');
    this.auth.setSessionCookie(req, res, token);
    return { user };
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(this.config.sessionCookie, { path: '/' });
  }

  @AllowPendingPassword()
  @Post('password')
  @HttpCode(204)
  changePassword(@Body() body: ChangePasswordDto, @CurrentUser() user: SessionUser) {
    return this.auth.changePassword(user.id, body.currentPassword, body.newPassword);
  }

  @AllowPendingPassword()
  @Get('me')
  async me(@CurrentUser() user: SessionUser) {
    const teams = await this.prisma.team.findMany({
      where: { id: { in: user.teamIds } },
      select: { id: true, name: true, activity: { select: { slug: true, name: true } } },
    });
    const activities = await this.prisma.activity.findMany({ where: { active: true }, select: { id: true, slug: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // canViewSales / canManageSales are role-level flags (owners; admin roles): a responsable's rights are in permissions[slug].
    return { ...user, teams, canViewDrafts: canViewDrafts(user), canViewSales: isOwner(user), canManageSales: isAdminRole(user.role), canViewJournal: canViewJournal(user), canViewRuns: canViewRuns(user), permissions: Object.fromEntries(activities.map((a) => [a.slug, permissionsIn(user, a.id)])) };
  }
}

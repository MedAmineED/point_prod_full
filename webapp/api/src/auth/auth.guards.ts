import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { AppConfig } from '../config/app-config';
import { PrismaService } from '../prisma/prisma.service';
import { ALLOW_PENDING_PASSWORD, IS_PUBLIC, ROLES, SessionUser } from './auth.decorators';

// Global guard: every route needs a valid session unless marked @Public().
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: SessionUser }>();
    const header = request.headers.authorization;
    const token = request.cookies?.[this.config.sessionCookie] ?? (header?.startsWith('Bearer ') ? header.slice(7) : null);
    if (!token) throw new UnauthorizedException('Not signed in');

    let userId: number;
    try {
      userId = (await this.jwt.verifyAsync<{ sub: number }>(token)).sub;
    } catch {
      throw new UnauthorizedException('Session expired');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { teams: true, activities: true } });
    if (!user?.active) throw new UnauthorizedException('Account disabled');
    request.user = {
      id: user.id,
      matricule: user.matricule,
      mustChangePassword: user.mustChangePassword,
      name: user.name,
      email: user.email,
      role: user.role,
      teamIds: user.teams.map((t) => t.teamId),
      activityAccess: user.activities.map(({ activityId, canEditAgents, canCorrect, canPublish, canManageTeams, canViewSales, canManageSales }) => ({ activityId, canEditAgents, canCorrect, canPublish, canManageTeams, canViewSales, canManageSales })),
    };
    if (user.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD, targets)) {
      throw new ForbiddenException('Choose your own password first');
    }

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, targets);
    if (roles?.length && !roles.includes(user.role)) throw new ForbiddenException('Not allowed for your role');
    return true;
  }
}

// Robot endpoints: authenticated by the shared ROBOT_API_KEY in the x-robot-key header.
@Injectable()
export class RobotKeyGuard implements CanActivate {
  constructor(private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const given = Buffer.from(String(context.switchToHttp().getRequest<Request>().headers['x-robot-key'] ?? ''));
    const expected = Buffer.from(this.config.robotApiKey);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException('Invalid robot key');
    }
    return true;
  }
}

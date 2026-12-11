import { BadRequestException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
import type { Request, Response } from 'express';
import { AppConfig } from '../config/app-config';
import { DECOY_HASH, hashPassword, normalizeMatricule, PASSWORD_MIN_LENGTH, verifyPassword } from '../common/password';
import { PrismaService } from '../prisma/prisma.service';

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

@Injectable()
export class AuthService {
  // Failed attempts per client IP, to slow down password guessing.
  private readonly failures = new Map<string, { count: number; since: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {}

  async login(matricule: string, password: string, ip: string) {
    const entry = this.failures.get(ip);
    if (entry && Date.now() - entry.since < WINDOW_MS && entry.count >= MAX_ATTEMPTS) {
      throw new HttpException('Too many attempts, try again in a few minutes', HttpStatus.TOO_MANY_REQUESTS);
    }

    const user = await this.prisma.user.findUnique({ where: { matricule: normalizeMatricule(matricule) } });
    // Same work whether or not the matricule exists, so timing does not reveal valid matricules.
    const valid = await verifyPassword(password, user?.passwordHash ?? (await DECOY_HASH));
    if (!user?.active || !valid) {
      const fresh = !entry || Date.now() - entry.since >= WINDOW_MS;
      this.failures.set(ip, { count: fresh ? 1 : entry.count + 1, since: fresh ? Date.now() : entry.since });
      throw new UnauthorizedException('Invalid matricule or password');
    }

    this.failures.delete(ip);
    return this.openSession(user);
  }

  /** Signs the session token of a user already identified (password sign-in, LBH-BOX single sign-on). */
  async openSession(user: User) {
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const token = await this.jwt.signAsync({ sub: user.id, role: user.role });
    return {
      token,
      user: { id: user.id, matricule: user.matricule, name: user.name, email: user.email, role: user.role, mustChangePassword: user.mustChangePassword },
    };
  }

  /** The one place the session cookie is written. */
  setSessionCookie(req: Request, res: Response, token: string) {
    res.cookie(this.config.sessionCookie, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      maxAge: this.config.sessionHours * 3600 * 1000,
      path: '/',
    });
  }

  async changePassword(userId: number, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(currentPassword, user.passwordHash))) throw new BadRequestException('Current password is incorrect');
    if (newPassword.length < PASSWORD_MIN_LENGTH) throw new BadRequestException(`The new password needs at least ${PASSWORD_MIN_LENGTH} characters`);
    if (newPassword === currentPassword) throw new BadRequestException('Choose a password different from the current one');
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false },
    });
  }
}

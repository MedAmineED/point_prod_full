import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { IsBoolean, IsEmail, IsEnum, IsOptional, IsString, Length, MinLength } from 'class-validator';
import { CurrentUser, Roles, SessionUser } from '../auth/auth.decorators';
import { generatePassword, hashPassword, normalizeMatricule } from '../common/password';
import { PrismaService } from '../prisma/prisma.service';

class UpdateUserDto {
  @IsOptional() @IsString() @Length(3, 32) matricule?: string;
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsEnum(Role) role?: Role;
  @IsOptional() @IsBoolean() active?: boolean;
}

class CreateUserDto extends UpdateUserDto {
  @IsString() @Length(3, 32) declare matricule: string;
  @IsString() @MinLength(2) declare name: string;
  @IsEmail() declare email: string;
  @IsEnum(Role) declare role: Role;
}

const select = {
  id: true, matricule: true, name: true, email: true, role: true, active: true,
  mustChangePassword: true, lastLoginAt: true, createdAt: true,
  teams: { select: { team: { select: { id: true, name: true, activity: { select: { name: true } } } } } },
} satisfies Prisma.UserSelect;

// Superadmins manage who can sign in. A temporary password is returned only when an account
// is created or its password reset; the user must replace it at the next sign-in.
@Roles(Role.SUPERADMIN)
@Controller('users')
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.user.findMany({ select, orderBy: [{ role: 'asc' }, { name: 'asc' }] });
  }

  @Post()
  async create(@Body() body: CreateUserDto) {
    const password = generatePassword();
    const user = await this.prisma.user
      .create({
        data: {
          matricule: normalizeMatricule(body.matricule),
          name: body.name,
          email: body.email.toLowerCase(),
          role: body.role,
          passwordHash: await hashPassword(password),
          mustChangePassword: true,
        },
        select,
      })
      .catch(this.unique);
    return { user, password };
  }

  @Patch(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: UpdateUserDto, @CurrentUser() me: SessionUser) {
    await this.requireUser(id);
    if (id === me.id && (body.active === false || (body.role && body.role !== Role.SUPERADMIN))) {
      throw new BadRequestException('You cannot disable or demote your own account');
    }
    const data = body;
    return this.prisma.user
      .update({
        where: { id },
        data: {
          ...data,
          ...(data.matricule ? { matricule: normalizeMatricule(data.matricule) } : {}),
          ...(data.email ? { email: data.email.toLowerCase() } : {}),
        },
        select,
      })
      .catch(this.unique);
  }

  @Post(':id/reset-password')
  async resetPassword(@Param('id', ParseIntPipe) id: number) {
    await this.requireUser(id);
    const password = generatePassword();
    await this.prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(password), mustChangePassword: true } });
    return { password };
  }

  private async requireUser(id: number) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  private unique = (err: unknown): never => {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const field = String((err.meta?.target as string[] | string | undefined) ?? '');
      throw new BadRequestException(field.includes('matricule') ? 'A user with this matricule already exists' : 'A user with this email already exists');
    }
    throw err;
  };
}

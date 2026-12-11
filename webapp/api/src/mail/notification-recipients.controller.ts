import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';
import { Roles } from '../auth/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';

class UpdateRecipientDto {
  @IsOptional() @IsBoolean() onSuccess?: boolean;
  @IsOptional() @IsBoolean() onPartial?: boolean;
  @IsOptional() @IsBoolean() onFailure?: boolean;
  @IsOptional() @IsBoolean() onPointProd?: boolean;
  /** null includes all current and future activities; an empty selection receives nothing. */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(100, { each: true })
  activitySlugs?: string[] | null;
}

class CreateRecipientDto extends UpdateRecipientDto {
  @IsEmail() email: string;
}

// Admins choose who receives which email.
@Roles(Role.ADMIN, Role.OWNER, Role.SUPERADMIN)
@Controller('notification-recipients')
export class NotificationRecipientsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.notificationRecipient.findMany({ orderBy: { email: 'asc' } });
  }

  @Post()
  async create(@Body() body: CreateRecipientDto) {
    const { activitySlugs, ...fields } = body;
    const scope = await this.scopeData(activitySlugs);
    return this.prisma.notificationRecipient.create({ data: { ...fields, ...scope, email: body.email.trim().toLowerCase() } }).catch(this.known);
  }

  @Patch(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: UpdateRecipientDto) {
    const { activitySlugs, ...fields } = body;
    const scope = await this.scopeData(activitySlugs);
    return this.prisma.notificationRecipient.update({ where: { id }, data: { ...fields, ...scope } }).catch(this.known);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number) {
    await this.prisma.notificationRecipient.delete({ where: { id } }).catch(this.known);
  }

  private async scopeData(value: unknown): Promise<Pick<Prisma.NotificationRecipientCreateInput, 'activitySlugs'>> {
    // Omission is a partial update, never a request to broaden an existing scope.
    if (value === undefined) return {};
    if (value === null) return { activitySlugs: Prisma.DbNull };
    if (!Array.isArray(value) || value.length > 100 || value.some(slug => typeof slug !== 'string' || !slug.length || slug.length > 100)) {
      throw new BadRequestException('Sélectionnez au maximum 100 activités valides');
    }
    const slugs = [...new Set(value as string[])];
    if (slugs.length) {
      const existing = await this.prisma.activity.findMany({ where: { slug: { in: slugs } }, select: { slug: true } });
      const known = new Set(existing.map(activity => activity.slug));
      if (slugs.some(slug => !known.has(slug))) throw new BadRequestException('Une activité sélectionnée est introuvable');
    }
    return { activitySlugs: slugs };
  }

  private known = (err: unknown): never => {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') throw new BadRequestException('Cette adresse est déjà dans la liste');
      if (err.code === 'P2025') throw new NotFoundException('Adresse introuvable');
    }
    throw err;
  };
}

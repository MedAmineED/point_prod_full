import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';

/** Skips the session check (login, robot endpoints with their own guard). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Reachable while the user still has to replace a temporary password (me, change password, logout). */
export const ALLOW_PENDING_PASSWORD = 'allowPendingPassword';
export const AllowPendingPassword = () => SetMetadata(ALLOW_PENDING_PASSWORD, true);

/** Restricts a route to the given roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export interface ActivityAccess {
  activityId: number;
  canEditAgents: boolean;
  canCorrect: boolean;
  canPublish: boolean;
  canManageTeams: boolean;
  /** May read the activity's sales list (Gestion → Accès). */
  canViewSales: boolean;
  /** May correct the activity's sales like an admin (remove, reassign, comment); includes the list. */
  canManageSales: boolean;
}

export interface SessionUser {
  id: number;
  matricule: string;
  mustChangePassword: boolean;
  name: string;
  email: string;
  role: Role;
  teamIds: number[];
  /** Activities opened to a responsable and what they may do there; other roles see all activities. */
  activityAccess: ActivityAccess[];
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): SessionUser => ctx.switchToHttp().getRequest().user,
);

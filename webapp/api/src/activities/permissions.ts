import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { ActivityAccess, SessionUser } from '../auth/auth.decorators';

export type Permission = Exclude<keyof ActivityAccess, 'activityId'>;

/**
 * Owners (the company's management) have every right an admin has. These are role capabilities, so no
 * account is named here: a new owner gets them. Only their dashboard opens on the published figures.
 */
export const isOwner = (user: SessionUser): boolean => user.role === Role.OWNER;

/** Admins, owners and IT (superadmin): the roles with every admin right. IT also manages user accounts. */
export const isAdminRole = (role: Role | string): boolean => role === Role.ADMIN || role === Role.OWNER || role === Role.SUPERADMIN;

/** Admins, owners and IT may do everything; responsables use their activity rights. */
export function can(user: SessionUser, activityId: number, permission: Permission): boolean {
  if (isAdminRole(user.role)) return true;
  if (user.role !== Role.RESPONSABLE) return false;
  return Boolean(user.activityAccess.find((a) => a.activityId === activityId)?.[permission]);
}

export const permissionsIn = (user: SessionUser, activityId: number): Record<Permission, boolean> => ({
  canEditAgents: can(user, activityId, 'canEditAgents'),
  canCorrect: can(user, activityId, 'canCorrect'),
  canPublish: can(user, activityId, 'canPublish'),
  canManageTeams: can(user, activityId, 'canManageTeams'),
  canViewSales: can(user, activityId, 'canViewSales'),
  canManageSales: can(user, activityId, 'canManageSales'),
});

/** Those who correct or publish work on live data; everyone else reads the published point prod. */
export const seesLive = (user: SessionUser, activityId: number) => can(user, activityId, 'canCorrect') || can(user, activityId, 'canPublish');

/** Owners open the draft point prod explicitly; responsables who correct or publish are on live data anyway. */
export const canViewDrafts = (user: SessionUser): boolean => isOwner(user);
/**
 * Correcting the sales of an activity (take a wrong one out of the figures, give it to the right agent, comment):
 * admins, owners and IT everywhere; a responsable where an admin gave them « Gérer les ventes » (Gestion → Accès),
 * for the teams in their scope (see rightsScope).
 */
export const canManageSales = (user: SessionUser, activityId: number): boolean => can(user, activityId, 'canManageSales');
/** The sales list of an activity: those who correct the sales, and the responsables given « Voir la liste des ventes ». */
export const canViewSales = (user: SessionUser, activityId: number): boolean => can(user, activityId, 'canViewSales') || canManageSales(user, activityId);
/** Whether any sales list is open to the account at all: refused before any lookup otherwise. */
export const canViewAnySales = (user: SessionUser): boolean => isAdminRole(user.role) || user.activityAccess.some((a) => a.canViewSales || a.canManageSales);
export const canManageAnySales = (user: SessionUser): boolean => isAdminRole(user.role) || user.activityAccess.some((a) => a.canManageSales);
/** The change journal is read by those who run the platform (see audit/audit.controller.ts). */
export const canViewJournal = (user: SessionUser): boolean => isAdminRole(user.role);
export const canViewRuns = (user: SessionUser): boolean => isAdminRole(user.role);

export type PointProdMode = 'live' | 'published';

/** Explicit page selection never overrides the caller's data permissions. */
export function pointProdMode(user: SessionUser, activityId: number, requested?: string): PointProdMode {
  // An owner's dashboard opens the published figures; the draft is a page they open explicitly.
  if (requested === undefined) return !isOwner(user) && seesLive(user, activityId) ? 'live' : 'published';
  if (requested !== 'live' && requested !== 'published') throw new BadRequestException('Unknown Point Prod view');
  if (requested === 'live' && !seesLive(user, activityId) && !canViewDrafts(user)) {
    throw new ForbiddenException('You cannot view draft Point Prod');
  }
  return requested;
}

/**
 * Which teams a responsable's rights reach in an activity: their own (team leader), or all of them
 * (undefined) when they have none there, as the responsable of the whole activity.
 */
export function rightsScope(user: SessionUser, activityTeamIds: number[]): number[] | undefined {
  if (user.role !== Role.RESPONSABLE) return undefined;
  const own = activityTeamIds.filter((id) => user.teamIds.includes(id));
  return own.length ? own : undefined;
}

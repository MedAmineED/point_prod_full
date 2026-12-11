import type { Role } from './types';

/** Admins, owners and IT (superadmin) have the same rights (see the API's activities/permissions.ts). */
export const isAdminRole = (role: Role | undefined | null): boolean => role === 'ADMIN' || role === 'OWNER' || role === 'SUPERADMIN';

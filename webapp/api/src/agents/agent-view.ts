import { Role } from '@prisma/client';
import { SessionUser } from '../auth/auth.decorators';
import { isAdminRole } from '../activities/permissions';

/** Adding a model scalar must not expose the restricted mapping through older agent endpoints. */
export function visibleAgent<T extends { agentEloquant?: string | null }>(agent: T, user: SessionUser): Omit<T, 'agentEloquant'> & { agentEloquant?: string | null } {
  if (isAdminRole(user.role) || user.role === Role.SUPERADMIN) return agent;
  const { agentEloquant: _, ...visible } = agent;
  return visible;
}

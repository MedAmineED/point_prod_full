import { Injectable, Logger } from '@nestjs/common';
import { Prisma, Role, User } from '@prisma/client';
import { normalizeMatricule } from '../common/password';
import { ROUTES } from '../audit/audit.interceptor';
import { AuditDetail, AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AppMeta, AppRole, AppUserState, CONTRACT_VERSION, KIT_BASE_PATH, KitError, parseStandardUser, StandardUser, UpsertResult } from './lbh-box-kit';
import { LbhBoxConfig } from './lbh-box.config';

/**
 * Stored for accounts opened by the portal: it is not a "scrypt$salt$hash" value, so verifyPassword()
 * refuses every password. Such a user comes in through single sign-on until a superadmin resets the password.
 */
export const NO_PASSWORD_HASH = 'lbh-box$sso-only';

// Same wording as the dashboard (web/lib/format.ts). Every role signs in; none is the default:
// without a role a person only stands in the staff directory.
const ROLE_LABEL: Record<Role, string> = {
  [Role.OWNER]: 'Owner',
  [Role.SUPERADMIN]: 'Superadmin',
  [Role.ADMIN]: 'Admin',
  [Role.RESPONSABLE]: 'Responsable',
};

export const appRoles = (): AppRole[] => Object.values(Role).map((key) => ({ key, label: ROLE_LABEL[key], canSignIn: true }));

/** null keeps the role as it is (or opens no account); an unknown key is refused. */
export function toRole(appRole: string | null): Role | undefined {
  if (appRole === null) return undefined;
  if (!(Object.values(Role) as string[]).includes(appRole)) throw new KitError('INVALID_PAYLOAD', `appRole must be one of ${Object.values(Role).join(', ')}`);
  return appRole as Role;
}

const accountState = (user: User): AppUserState => ({ matricule: user.matricule, appUserId: String(user.id), active: user.active, appRole: user.role, canSignIn: user.active });

/** In the staff directory only: the matricule is the row's key, there is nothing to disable and no way to sign in. */
const directoryState = (matricule: string): AppUserState => ({ matricule, appUserId: matricule, active: true, appRole: null, canSignIn: false });

/** Directory fields the portal knows. A value it does not have (null) leaves the one already stored. */
const directoryFields = (person: StandardUser) => ({
  fullName: `${person.firstName} ${person.lastName}`,
  email: person.email ?? undefined,
  jobTitle: person.jobTitle ?? undefined,
  activity: person.activity?.name ?? undefined,
});

/** What the journal keeps of an account, before and after a change by the portal. */
const journalView = (user: User | null) => (user ? { nom: user.name, email: user.email, rôle: user.role, actif: user.active } : null);

const conflict = (err: unknown): never => {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new KitError('CONFLICT', 'Another account already uses this email or matricule');
  throw err;
};

// What LBH-BOX may do here. The matricule is the only key. A person is always kept in the staff
// directory (Employee); a sign-in account (User) exists only for those given a role. Agents, their
// teams and sales, passwords and access rights stay the application's own: nothing here touches them.
@Injectable()
export class LbhBoxService {
  private readonly logger = new Logger('LbhBox');

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: LbhBoxConfig,
    private readonly audit: AuditService,
  ) {}

  meta(): AppMeta {
    return { app: this.config.appKey, contract: CONTRACT_VERSION, roles: appRoles(), capabilities: { provisioning: true, sso: true } };
  }

  /** Everyone known by matricule: accounts first, then the directory entries without account. */
  async list(): Promise<AppUserState[]> {
    const [users, employees] = await Promise.all([
      this.prisma.user.findMany({ orderBy: { matricule: 'asc' } }),
      this.prisma.employee.findMany({ select: { matricule: true }, orderBy: { matricule: 'asc' } }),
    ]);
    const withAccount = new Set(users.map((u) => u.matricule));
    return [...users.map(accountState), ...employees.filter((e) => !withAccount.has(e.matricule)).map((e) => directoryState(e.matricule))];
  }

  async find(matricule: string): Promise<AppUserState> {
    const key = normalizeMatricule(matricule);
    const user = await this.prisma.user.findUnique({ where: { matricule: key } });
    if (user) return accountState(user);
    if (await this.prisma.employee.findUnique({ where: { matricule: key }, select: { matricule: true } })) return directoryState(key);
    throw new KitError('NOT_FOUND', `No one with matricule ${key}`);
  }

  async upsert(matricule: string, body: unknown): Promise<UpsertResult> {
    const person = parseStandardUser(body, normalizeMatricule(matricule));
    const role = toRole(person.appRole);

    const outcome = await this.prisma
      .$transaction(async (db) => {
        const [known, account] = await Promise.all([
          db.employee.findUnique({ where: { matricule: person.matricule }, select: { matricule: true } }),
          db.user.findUnique({ where: { matricule: person.matricule } }),
        ]);
        const fields = directoryFields(person);
        const employee = await db.employee.upsert({ where: { matricule: person.matricule }, create: { matricule: person.matricule, ...fields }, update: fields });
        // Same display name as an account opened from the directory by an admin.
        const name = employee.workName ?? employee.fullName;

        if (account) {
          const user = await db.user.update({ where: { id: account.id }, data: { name, email: person.email ?? undefined, active: person.active, role } });
          return { state: { ...accountState(user), created: !known }, before: account, after: user };
        }
        if (!role) return { state: { ...directoryState(person.matricule), created: !known }, before: null, after: null };
        if (!person.email) throw new KitError('INVALID_PAYLOAD', 'email is required to open an account with a role');
        const user = await db.user.create({
          data: { matricule: person.matricule, name, email: person.email, role, active: person.active, passwordHash: NO_PASSWORD_HASH, mustChangePassword: false },
        });
        return { state: { ...accountState(user), created: true }, before: null, after: user };
      })
      .catch(conflict);

    const result = outcome.state;
    this.logger.log(`upsert ${result.matricule}: ${result.created ? 'created' : 'updated'}, role ${result.appRole ?? 'none (directory only)'}, active ${result.active}`);
    await this.journal('PUT', `users/${result.matricule}`, {
      action: ROUTES['PUT /lbh-box/v1/users/:matricule'][0],
      summary: outcome.after
        ? `LBH-BOX : compte ${result.matricule} ${outcome.before ? 'mis à jour' : 'créé'} (${outcome.after.name}, ${outcome.after.role}, ${outcome.after.active ? 'actif' : 'désactivé'})`
        : `LBH-BOX : ${result.matricule} ${result.created ? 'ajouté à' : 'mis à jour dans'} l’annuaire, sans compte`,
      target: outcome.after ? `user:${outcome.after.id}` : `employee:${result.matricule}`,
      before: journalView(outcome.before),
      after: journalView(outcome.after),
    });
    return result;
  }

  /** Enables or disables the sign-in account. A directory entry has no status: it is returned as it is. */
  async setActive(matricule: string, active: unknown): Promise<AppUserState> {
    if (typeof active !== 'boolean') throw new KitError('INVALID_PAYLOAD', 'active must be a boolean');
    const current = await this.find(matricule);
    if (current.appRole === null) {
      this.logger.log(`status ${current.matricule}: no account, nothing to ${active ? 'enable' : 'disable'}`);
      return current;
    }
    const user = await this.prisma.user.update({ where: { matricule: current.matricule }, data: { active } });
    this.logger.log(`status ${user.matricule}: ${active ? 'enabled' : 'disabled'}`);
    await this.journal('PATCH', `users/${user.matricule}/status`, {
      action: ROUTES['PATCH /lbh-box/v1/users/:matricule/status'][0],
      summary: `LBH-BOX : compte ${user.matricule} (${user.name}) ${active ? 'activé' : 'désactivé'}`,
      target: `user:${user.id}`,
      before: { actif: current.active },
      after: { actif: user.active },
    });
    return accountState(user);
  }

  /**
   * The portal's changes stand in the application's journal next to those of signed-in users, under the
   * name "LBH-BOX". The change itself is done: a journal failure is reported, never turned into a failed request.
   */
  private async journal(method: string, route: string, detail: AuditDetail) {
    try {
      await this.audit.write({ user: { id: null, name: 'LBH-BOX', role: 'SYSTEM' }, method, path: `/api/${KIT_BASE_PATH}/${route}`, outcome: 'ok', status: 200 }, [detail], detail);
    } catch (err) {
      this.logger.error(`Journal entry not written for ${detail.action} ${detail.target}: ${(err as Error).message}`);
    }
  }

  /** The account a sign-on ticket is for; refused when it does not exist or is disabled. */
  async accountFor(matricule: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { matricule: normalizeMatricule(matricule) } });
    if (!user) throw new KitError('USER_UNKNOWN');
    if (!user.active) throw new KitError('USER_INACTIVE');
    return user;
  }
}

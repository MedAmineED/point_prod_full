/**
 * LBH-BOX integration kit — contract v1.
 *
 * One file, no dependency other than node:crypto. The portal uses it to sign, every application
 * copies it unchanged to verify. Whatever the application does with the data afterwards (its own
 * tables, roles, sessions) stays its own business: only this wire format is shared.
 *
 * Two channels, two kinds of key:
 *  - Provisioning (portal server -> app server): HMAC-SHA256 with a secret known to that one app.
 *  - Single sign-on (browser carries a ticket): Ed25519 signature. Apps only hold the PUBLIC key,
 *    so a compromised app cannot mint tickets for the other apps.
 */
import { createHash, createHmac, createPublicKey, createPrivateKey, randomBytes, sign, timingSafeEqual, verify, KeyObject } from 'node:crypto';

// ───────────────────────────── Contract ─────────────────────────────

export const CONTRACT_VERSION = 1;
/** Mounted under each application's own API prefix, e.g. https://app/api/lbh-box/v1/users. */
export const KIT_BASE_PATH = 'lbh-box/v1';
export const ISSUER = 'lbh-box';

export const HEADERS = {
  keyId: 'x-lbhbox-key-id',
  timestamp: 'x-lbhbox-timestamp',
  nonce: 'x-lbhbox-nonce',
  signature: 'x-lbhbox-signature',
} as const;

/** Requests older or newer than this are refused. */
export const REQUEST_MAX_SKEW_SECONDS = 60;
/** A sign-on ticket lives this long, and can be used once. */
export const TICKET_TTL_SECONDS = 45;
export const CLOCK_TOLERANCE_SECONDS = 5;

/** What a person does in the company. Applications map it to their own roles. */
export const CATEGORIES = ['DIRECTION', 'ADMIN', 'IT', 'HR', 'MANAGER', 'TEAM_LEADER', 'QUALITY', 'TRAINER', 'AGENT'] as const;
export type Category = (typeof CATEGORIES)[number];

/** The one structure every application receives for a person. */
export interface StandardUser {
  /** Immutable identifier allocated by LBH-BOX, e.g. EMP-10215. The only key between systems. */
  matricule: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  category: Category;
  activity: { code: string; name: string } | null;
  /** ISO date (YYYY-MM-DD). */
  hiredAt: string | null;
  /** Whether the account must be usable in THIS application. */
  active: boolean;
  /** One of the role keys the application lists in its meta, or null for the application's default. */
  appRole: string | null;
}

export interface AppRole {
  key: string;
  label: string;
  /** Used when the portal sends appRole = null. */
  isDefault?: boolean;
  /** Roles whose holders may open the application from the portal. */
  canSignIn?: boolean;
}

export interface AppMeta {
  app: string;
  contract: number;
  roles: AppRole[];
  capabilities: { provisioning: boolean; sso: boolean };
}

/** What an application answers for one person. */
export interface AppUserState {
  matricule: string;
  /** The application's own identifier, as text. */
  appUserId: string;
  active: boolean;
  appRole: string | null;
  /** False when the account exists but cannot open a session (e.g. a role without access). */
  canSignIn: boolean;
}

export interface UpsertResult extends AppUserState {
  created: boolean;
}

export const ERROR_CODES = ['BAD_SIGNATURE', 'STALE_REQUEST', 'REPLAYED', 'UNKNOWN_KEY', 'INVALID_PAYLOAD', 'NOT_FOUND', 'CONFLICT', 'TICKET_INVALID', 'TICKET_EXPIRED', 'TICKET_USED', 'USER_INACTIVE', 'USER_UNKNOWN'] as const;
export type KitErrorCode = (typeof ERROR_CODES)[number];

export class KitError extends Error {
  constructor(public readonly code: KitErrorCode, message?: string) {
    super(message ?? code);
  }
}

// ───────────────────────────── Helpers ─────────────────────────────

const b64url = (data: Buffer | string) => Buffer.from(data).toString('base64url');
const sha256 = (data: string) => createHash('sha256').update(data, 'utf8').digest('hex');
const nowSeconds = () => Math.floor(Date.now() / 1000);

const safeEqual = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

/** JSON with object keys sorted, so both sides hash the same bytes whatever their serializer does. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return '';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v ?? null)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/**
 * Remembers identifiers until they expire, to refuse a second use (request nonces, ticket ids).
 * In memory: enough for one process per application. Swap `has`/`add` for a shared store when an
 * application runs several instances.
 */
export class ReplayGuard {
  private seen = new Map<string, number>();
  constructor(private readonly maxEntries = 50_000) {}

  /** True the first time an id is presented, false afterwards (until it expires). */
  claim(id: string, ttlSeconds: number): boolean {
    const now = Date.now();
    if (this.seen.size >= this.maxEntries) for (const [key, until] of this.seen) if (until <= now) this.seen.delete(key);
    const until = this.seen.get(id);
    if (until && until > now) return false;
    this.seen.set(id, now + ttlSeconds * 1000);
    return true;
  }
}

// ───────────────────── Provisioning: signed requests ─────────────────────

export interface SignedRequestParts {
  method: string;
  /** Path and query exactly as sent, starting with "/". */
  path: string;
  body?: unknown;
}

const requestBase = (p: SignedRequestParts, timestamp: string, nonce: string) =>
  ['v1', p.method.toUpperCase(), p.path, timestamp, nonce, sha256(canonicalJson(p.body))].join('\n');

/** Portal side: the headers to add to a request. */
export function signRequest(parts: SignedRequestParts, keyId: string, secret: string): Record<string, string> {
  const timestamp = String(nowSeconds());
  const nonce = randomBytes(16).toString('hex');
  return {
    [HEADERS.keyId]: keyId,
    [HEADERS.timestamp]: timestamp,
    [HEADERS.nonce]: nonce,
    [HEADERS.signature]: createHmac('sha256', secret).update(requestBase(parts, timestamp, nonce)).digest('hex'),
  };
}

type HeaderBag = Record<string, string | string[] | undefined>;
const header = (headers: HeaderBag, name: string) => {
  const value = headers[name];
  return (Array.isArray(value) ? value[0] : value) ?? '';
};

/**
 * Application side: throws a KitError unless the request was signed by the portal, recently, and
 * is seen for the first time.
 */
export function verifyRequest(parts: SignedRequestParts, headers: HeaderBag, expected: { keyId: string; secret: string }, replay: ReplayGuard): void {
  const [keyId, timestamp, nonce, signature] = [header(headers, HEADERS.keyId), header(headers, HEADERS.timestamp), header(headers, HEADERS.nonce), header(headers, HEADERS.signature)];
  if (!expected.secret || expected.secret.length < 32) throw new KitError('UNKNOWN_KEY', 'Integration secret is not configured');
  if (!keyId || !safeEqual(keyId, expected.keyId)) throw new KitError('UNKNOWN_KEY');
  if (!/^\d{10}$/.test(timestamp) || !/^[0-9a-f]{32}$/.test(nonce)) throw new KitError('BAD_SIGNATURE');
  if (Math.abs(nowSeconds() - Number(timestamp)) > REQUEST_MAX_SKEW_SECONDS) throw new KitError('STALE_REQUEST');
  const wanted = createHmac('sha256', expected.secret).update(requestBase(parts, timestamp, nonce)).digest('hex');
  if (!safeEqual(signature, wanted)) throw new KitError('BAD_SIGNATURE');
  // Checked after the signature, so strangers cannot fill the guard.
  if (!replay.claim(`req:${nonce}`, REQUEST_MAX_SKEW_SECONDS * 2)) throw new KitError('REPLAYED');
}

// ───────────────────── Single sign-on: tickets ─────────────────────

export interface TicketClaims {
  iss: typeof ISSUER;
  /** The application key the ticket is for. A ticket for another app is refused. */
  aud: string;
  /** Matricule of the person signing in. */
  sub: string;
  jti: string;
  iat: number;
  exp: number;
  /** Where the application should land the user, when the portal asks for a specific page. */
  redirect?: string;
}

const TICKET_HEADER = { alg: 'EdDSA', typ: 'LBHBOX-SSO+JWT' } as const;

/** Portal side. `privateKey` is the Ed25519 private key (PEM). */
export function signTicket(claims: { aud: string; sub: string; redirect?: string }, privateKey: KeyObject | string, keyId: string): { ticket: string; jti: string; exp: number } {
  const key = typeof privateKey === 'string' ? createPrivateKey(privateKey) : privateKey;
  const iat = nowSeconds();
  const payload: TicketClaims = { iss: ISSUER, aud: claims.aud, sub: claims.sub, jti: randomBytes(24).toString('base64url'), iat, exp: iat + TICKET_TTL_SECONDS, ...(claims.redirect ? { redirect: claims.redirect } : {}) };
  const data = `${b64url(JSON.stringify({ ...TICKET_HEADER, kid: keyId }))}.${b64url(JSON.stringify(payload))}`;
  return { ticket: `${data}.${b64url(sign(null, Buffer.from(data), key))}`, jti: payload.jti, exp: payload.exp };
}

/**
 * Application side: returns the claims, or throws a KitError. `publicKey` is the portal's Ed25519
 * public key (PEM), `audience` the application's own key.
 */
export function verifyTicket(ticket: string, publicKey: KeyObject | string, audience: string, replay: ReplayGuard): TicketClaims {
  const parts = typeof ticket === 'string' ? ticket.split('.') : [];
  if (parts.length !== 3 || ticket.length > 2048) throw new KitError('TICKET_INVALID');
  let head: { alg?: string; typ?: string }, claims: TicketClaims;
  try {
    head = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new KitError('TICKET_INVALID');
  }
  // The algorithm is fixed: a ticket announcing anything else is refused before any verification.
  if (head.alg !== TICKET_HEADER.alg || head.typ !== TICKET_HEADER.typ) throw new KitError('TICKET_INVALID');
  const key = typeof publicKey === 'string' ? createPublicKey(publicKey) : publicKey;
  if (key.asymmetricKeyType !== 'ed25519') throw new KitError('TICKET_INVALID', 'Portal public key must be Ed25519');
  if (!verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'))) throw new KitError('TICKET_INVALID');

  const now = nowSeconds();
  if (claims.iss !== ISSUER || claims.aud !== audience || typeof claims.sub !== 'string' || !claims.sub || typeof claims.jti !== 'string') throw new KitError('TICKET_INVALID');
  if (typeof claims.exp !== 'number' || typeof claims.iat !== 'number' || claims.exp - claims.iat > TICKET_TTL_SECONDS) throw new KitError('TICKET_INVALID');
  if (claims.iat > now + CLOCK_TOLERANCE_SECONDS) throw new KitError('TICKET_INVALID');
  if (claims.exp < now - CLOCK_TOLERANCE_SECONDS) throw new KitError('TICKET_EXPIRED');
  if (!replay.claim(`sso:${claims.jti}`, TICKET_TTL_SECONDS + CLOCK_TOLERANCE_SECONDS * 2)) throw new KitError('TICKET_USED');
  return claims;
}

/** Only same-application relative paths are accepted as a landing page. */
export function safeRedirectPath(candidate: string | undefined, fallback = '/'): string {
  return candidate && /^\/(?!\/)[\w\-./?=&%]*$/.test(candidate) ? candidate : fallback;
}

// ───────────────────── Payload validation ─────────────────────

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);

/** Application side: checks the shape of a user payload and returns it typed. Throws INVALID_PAYLOAD. */
export function parseStandardUser(input: unknown, matriculeFromPath?: string): StandardUser {
  const fail = (why: string): never => {
    throw new KitError('INVALID_PAYLOAD', why);
  };
  if (!input || typeof input !== 'object') fail('body must be an object');
  const b = input as Record<string, unknown>;
  const matricule = text(b.matricule, 32) ?? fail('matricule is required');
  if (!/^[A-Z]{2,6}-\d{3,8}$/.test(matricule)) fail('matricule has an unexpected format');
  if (matriculeFromPath && matriculeFromPath !== matricule) fail('matricule differs between path and body');
  const firstName = text(b.firstName, 120) ?? fail('firstName is required');
  const lastName = text(b.lastName, 120) ?? fail('lastName is required');
  const email = b.email == null ? null : text(b.email, 190)?.toLowerCase() ?? fail('email is invalid');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('email is invalid');
  if (!CATEGORIES.includes(b.category as Category)) fail('category is invalid');
  if (typeof b.active !== 'boolean') fail('active must be a boolean');
  const activity = b.activity as { code?: unknown; name?: unknown } | null | undefined;
  if (activity != null && (!text(activity.code, 64) || !text(activity.name, 120))) fail('activity is invalid');
  const hiredAt = b.hiredAt == null ? null : text(b.hiredAt, 10);
  if (b.hiredAt != null && !(hiredAt && /^\d{4}-\d{2}-\d{2}$/.test(hiredAt))) fail('hiredAt must be YYYY-MM-DD');
  return {
    matricule,
    firstName,
    lastName,
    email,
    phone: b.phone == null ? null : text(b.phone, 32),
    jobTitle: b.jobTitle == null ? null : text(b.jobTitle, 120),
    category: b.category as Category,
    activity: activity ? { code: text(activity.code, 64)!, name: text(activity.name, 120)! } : null,
    hiredAt,
    active: b.active as boolean,
    appRole: b.appRole == null ? null : text(b.appRole, 64) ?? fail('appRole is invalid'),
  };
}

/** HTTP status an application should answer for each error. */
export const ERROR_STATUS: Record<KitErrorCode, number> = {
  BAD_SIGNATURE: 401, STALE_REQUEST: 401, REPLAYED: 401, UNKNOWN_KEY: 401,
  INVALID_PAYLOAD: 422, NOT_FOUND: 404, CONFLICT: 409,
  TICKET_INVALID: 401, TICKET_EXPIRED: 401, TICKET_USED: 401, USER_INACTIVE: 403, USER_UNKNOWN: 403,
};

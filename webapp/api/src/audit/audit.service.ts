import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AsyncLocalStorage } from 'node:async_hooks';
import { toDbDate } from '../common/dates';
import { PrismaService } from '../prisma/prisma.service';

/**
 * What a change says about itself for the journal. Services describe their own changes with the
 * values before and after; the interceptor adds who, when and the request, and writes the entry.
 */
export interface AuditDetail {
  action: string;
  /** In French, as the journal shows it: "Vente « … » retirée : doublon". */
  summary: string;
  activityId?: number;
  /** "sale:123", "agent:45", "kpi:QOS_GRAFANA". */
  target?: string;
  /** The point prod day concerned (YYYY-MM-DD). */
  date?: string;
  before?: unknown;
  after?: unknown;
  extra?: Record<string, unknown>;
}

export interface AuditRequest {
  /** id null: the platform itself (see system()). */
  user: { id: number | null; name: string; role: string };
  method: string;
  path: string;
  outcome: 'ok' | 'error';
  status: number;
  /** Route parameters and the request body without secrets, for changes no service described. */
  request?: Record<string, unknown>;
  error?: string;
}

/** Where a request's services leave their descriptions (one store per request, see AuditInterceptor). */
export const auditContext = new AsyncLocalStorage<{ details: AuditDetail[] }>();

const SECRET = /pass|secret|token|hash|code/i;
const MAX_JSON = 20_000;

/** A copy without passwords, codes or tokens, cut down if it is very large (e.g. an agent import). */
export function sanitize(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (depth > 6) return '…';
  if (Array.isArray(value)) return value.length > 200 ? [...value.slice(0, 200).map((v) => sanitize(v, depth + 1)), `… ${value.length - 200} de plus`] : value.map((v) => sanitize(v, depth + 1));
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET.test(k) ? '[masqué]' : sanitize(v, depth + 1)]));
}

const json = (value: unknown): Prisma.InputJsonValue | undefined => {
  if (value === undefined) return undefined;
  const text = JSON.stringify(value);
  return (text.length > MAX_JSON ? { tronqué: text.slice(0, MAX_JSON) } : JSON.parse(text)) as Prisma.InputJsonValue;
};

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Describes a change of the current request; the interceptor writes it once the request ends. */
  describe(detail: AuditDetail) {
    auditContext.getStore()?.details.push(detail);
  }

  /** Journals what the platform did by itself (automatic publication), outside any request. */
  async system(detail: AuditDetail, request: Omit<AuditRequest, 'user' | 'request'>) {
    await this.write({ ...request, user: { id: null, name: 'Publication automatique', role: 'SYSTEM' } }, [detail], detail);
  }

  /** Writes the request's entries: the services' descriptions, or one generic entry. */
  async write(request: AuditRequest, details: AuditDetail[], fallback: AuditDetail) {
    const entries = details.length ? details : [fallback];
    await this.prisma.auditLog.createMany({
      data: entries.map((d) => {
        const day = d.date ?? fallback.date;
        return {
        userId: request.user.id,
        userName: request.user.name,
        userRole: request.user.role,
        activityId: d.activityId ?? fallback.activityId ?? null,
        action: d.action,
        summary: (request.outcome === 'error' ? `Refusé ou échoué : ${d.summary}` : d.summary).slice(0, 1000),
        target: d.target ?? fallback.target ?? null,
        date: day ? toDbDate(day) : null,
        method: request.method,
        path: request.path.slice(0, 255),
        outcome: request.outcome,
        status: request.status,
        details: json({
          ...(d.before !== undefined ? { avant: d.before } : {}),
          ...(d.after !== undefined ? { après: d.after } : {}),
          ...(d.extra ?? {}),
          ...(details.length ? {} : { requête: request.request }),
          ...(request.error ? { erreur: request.error } : {}),
        }),
        };
      }),
    });
  }
}

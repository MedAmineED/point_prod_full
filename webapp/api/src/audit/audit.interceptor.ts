import { CallHandler, ExecutionContext, HttpException, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable } from 'rxjs';
import type { SessionUser } from '../auth/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditDetail, auditContext, AuditService, sanitize } from './audit.service';

const CHANGES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Signing in has no user yet, the robot has its own run history, the public page changes nothing. */
const NOT_JOURNALED = /^\/api\/(auth\/login|ingest|public)(\/|$)/;

/** The French name and key of every change route, for the entries no service describes in detail. */
export const ROUTES: Record<string, [action: string, label: string]> = {
  'POST /activities/:slug/agents': ['agent.create', 'Agent ajouté'],
  'POST /activities/:slug/agents/import': ['agent.import', 'Agents importés'],
  'PATCH /activities/:slug/agents/:id': ['agent.update', 'Agent modifié'],
  'DELETE /activities/:slug/agents/:id': ['agent.delete', 'Agent supprimé'],
  'POST /activities/:slug/agents/:id/restore': ['agent.restore', 'Agent rétabli'],
  'POST /activities/:slug/point-prod/:date/publish': ['point-prod.publish', 'Point prod publié'],
  'PUT /activities/:slug/point-prod/:date/corrections/:agentId': ['point-prod.correct', 'Valeurs d’un agent corrigées'],
  'PUT /activities/:slug/point-prod/:date/kpis/:key': ['kpi.set', 'Indicateur saisi'],
  'DELETE /activities/:slug/point-prod/:date/kpis/:key': ['kpi.clear', 'Indicateur rendu à la source'],
  'POST /activities/:slug/sales/:id/remove': ['sale.remove', 'Vente retirée'],
  'POST /activities/:slug/sales/:id/restore': ['sale.restore', 'Vente rétablie'],
  'POST /activities/:slug/sales/:id/reassign': ['sale.reassign', 'Vente attribuée à un autre agent'],
  'POST /activities/:slug/sales/:id/comments': ['sale.comment', 'Commentaire sur une vente'],
  'PATCH /activities/:slug/debordement/agents/:id': ['debordement.agent', 'Agent Débordement modifié'],
  'POST /activities/:slug/teams': ['team.create', 'Équipe créée'],
  'PATCH /activities/:slug/teams/:id': ['team.update', 'Équipe modifiée'],
  'DELETE /activities/:slug/teams/:id': ['team.delete', 'Équipe supprimée'],
  'POST /activities/:slug/teams/:id/members': ['team.members', 'Agents ajoutés à une équipe'],
  'POST /activities/:slug/teams/remove-agents': ['team.remove-agents', 'Agents retirés d’une équipe'],
  'POST /activities/:slug/teams/move-agents': ['team.move-agents', 'Agents déplacés d’équipe'],
  'POST /access/responsables': ['access.responsable', 'Responsable créé'],
  'PUT /access/:userId': ['access.update', 'Accès d’un responsable modifiés'],
  'POST /notification-recipients': ['notification.create', 'Destinataire d’e-mails ajouté'],
  'PATCH /notification-recipients/:id': ['notification.update', 'Destinataire d’e-mails modifié'],
  'DELETE /notification-recipients/:id': ['notification.delete', 'Destinataire d’e-mails supprimé'],
  'POST /users': ['user.create', 'Utilisateur créé'],
  'PATCH /users/:id': ['user.update', 'Utilisateur modifié'],
  'POST /users/:id/reset-password': ['user.reset-password', 'Mot de passe d’un utilisateur réinitialisé'],
  'POST /manage/activities': ['activity.create', 'Activité créée'],
  'PATCH /manage/activities/:id': ['activity.update', 'Activité modifiée'],
  'PUT /manage/activities/:id/publishing': ['activity.publishing', 'Publication du point prod réglée'],
  'POST /auth/logout': ['auth.logout', 'Déconnexion'],
  'POST /auth/password': ['auth.password', 'Mot de passe personnel changé'],
  // Changes by the LBH-BOX portal: no signed-in user, so lbh-box/lbh-box.service.ts writes these entries itself.
  'PUT /lbh-box/v1/users/:matricule': ['lbh-box.upsert', 'Personne créée ou mise à jour par LBH-BOX'],
  'PATCH /lbh-box/v1/users/:matricule/status': ['lbh-box.status', 'Compte activé ou désactivé par LBH-BOX'],
  // Like the sign-in screen, a sign-on from the portal is not journaled.
  'POST /lbh-box/v1/sso': ['lbh-box.sso', 'Connexion depuis LBH-BOX'],
};

/**
 * Journals every change made by a signed-in user, whether it succeeds or is refused: the services'
 * own descriptions when they give some (with the values before and after), otherwise one entry
 * naming the route, its parameters and the request without secrets.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Journal');
  private readonly activityIds = new Map<string, number>();

  constructor(private readonly audit: AuditService, private readonly prisma: PrismaService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<Request & { user?: SessionUser }>();
    if (!CHANGES.has(req.method) || !req.user || NOT_JOURNALED.test(req.path)) return next.handle();

    const store = { details: [] as AuditDetail[] };
    return new Observable((subscriber) => {
      const subscription = auditContext.run(store, () =>
        next.handle().subscribe({
          next: (value) => {
            const res = ctx.switchToHttp().getResponse<Response>();
            void this.save(req, res.statusCode || 200, store.details).finally(() => {
              subscriber.next(value);
              subscriber.complete();
            });
          },
          error: (error: unknown) => {
            const status = error instanceof HttpException ? error.getStatus() : 500;
            void this.save(req, status, store.details, error).finally(() => subscriber.error(error));
          },
        }),
      );
      return () => subscription.unsubscribe();
    });
  }

  private async save(req: Request & { user?: SessionUser }, status: number, details: AuditDetail[], error?: unknown) {
    try {
      const route = String((req.route as { path?: string } | undefined)?.path ?? req.path).replace(/^\/api/, '');
      const [action, label] = ROUTES[`${req.method} ${route}`] ?? [`${req.method.toLowerCase()} ${route}`, `${req.method} ${route}`];
      const params = { ...req.params };
      const slug = typeof params.slug === 'string' ? params.slug : undefined;
      const idParam = Object.entries(params).find(([k]) => k !== 'slug' && k !== 'date');
      const fallback: AuditDetail = {
        action,
        summary: [label, idParam ? `(#${idParam[1]})` : null, params.date ? `le ${params.date}` : null].filter(Boolean).join(' '),
        activityId: slug ? await this.activityId(slug) : undefined,
        target: idParam ? `${idParam[0]}:${idParam[1]}` : undefined,
        date: typeof params.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : undefined,
      };
      const message = error instanceof HttpException ? JSON.stringify(error.getResponse()) : error instanceof Error ? error.message : undefined;
      await this.audit.write(
        {
          user: { id: req.user!.id, name: req.user!.name, role: req.user!.role },
          method: req.method,
          path: req.originalUrl ?? req.path,
          outcome: error ? 'error' : 'ok',
          status,
          request: sanitize({ paramètres: params, ...(req.body && Object.keys(req.body).length ? { contenu: req.body } : {}) }) as Record<string, unknown>,
          error: message?.slice(0, 1000),
        },
        details,
        fallback,
      );
    } catch (e) {
      // The change itself is done: a journal failure is reported, never turned into a failed request.
      this.logger.error(`Journal entry not written for ${req.method} ${req.path}: ${(e as Error).message}`);
    }
  }

  private async activityId(slug: string) {
    if (!this.activityIds.has(slug)) {
      const activity = await this.prisma.activity.findUnique({ where: { slug }, select: { id: true } });
      if (activity) this.activityIds.set(slug, activity.id);
    }
    return this.activityIds.get(slug);
  }
}

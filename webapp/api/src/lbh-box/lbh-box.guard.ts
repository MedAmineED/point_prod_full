import { ArgumentsHost, CanActivate, Catch, ExceptionFilter, ExecutionContext, Injectable, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ERROR_STATUS, KitError, ReplayGuard, verifyRequest } from './lbh-box-kit';
import { LbhBoxConfig } from './lbh-box.config';

// Provisioning endpoints: authenticated by the portal's signature (x-lbhbox-* headers) instead of a user session.
@Injectable()
export class LbhBoxSignatureGuard implements CanActivate {
  constructor(
    private readonly config: LbhBoxConfig,
    private readonly replay: ReplayGuard,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const { appKey, secret } = this.config;
    if (!this.config.configured) throw new KitError('UNKNOWN_KEY', 'LBH-BOX integration is not configured');
    // The portal signs the path exactly as it sends it, global prefix and query included.
    const body = request.method === 'GET' ? undefined : request.body;
    verifyRequest({ method: request.method, path: request.originalUrl, body }, request.headers, { keyId: appKey, secret }, this.replay);
    return true;
  }
}

// Contract errors leave as { error, message } with the status the kit gives each code.
@Catch(KitError)
export class KitErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('LbhBox');

  catch(error: KitError, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    this.logger.warn(`${request.method} ${request.originalUrl} refused: ${error.code}`);
    http.getResponse<Response>().status(ERROR_STATUS[error.code]).json({ error: error.code, message: error.message });
  }
}

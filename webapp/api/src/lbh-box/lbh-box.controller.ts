import { Body, Controller, Get, Logger, Param, Patch, Post, Put, Req, Res, UseFilters, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../auth/auth.decorators';
import { AuthService } from '../auth/auth.service';
import { KitError, ReplayGuard, safeRedirectPath, verifyTicket } from './lbh-box-kit';
import { LbhBoxConfig } from './lbh-box.config';
import { KitErrorFilter, LbhBoxSignatureGuard } from './lbh-box.guard';
import { LbhBoxService } from './lbh-box.service';

const LOGIN_PAGE = '/login';
const HOME_PAGE = '/';
/** Where the sign-in screen sends a user who still has a temporary password to replace. */
const ACCOUNT_PAGE = '/account';
const SSO_ERROR_PARAM = 'sso_error';
/** Sent to the sign-in page when the failure is ours (database, bad key), not one the contract names. */
const SERVER_ERROR = 'SERVER_ERROR';

type Payload = Record<string, unknown> | undefined;

// The path is the kit's KIT_BASE_PATH, written out because the journal's route check (audit/audit.spec.ts)
// reads the controllers' source; lbh-box.spec.ts checks both stay equal.

// Portal server -> this API: creates, updates, enables and disables people. Never deletes.
@Public()
@UseGuards(LbhBoxSignatureGuard)
@UseFilters(KitErrorFilter)
@Controller('lbh-box/v1')
export class LbhBoxProvisioningController {
  constructor(private readonly people: LbhBoxService) {}

  @Get('meta')
  meta() {
    return this.people.meta();
  }

  @Get('users')
  list() {
    return this.people.list();
  }

  @Get('users/:matricule')
  find(@Param('matricule') matricule: string) {
    return this.people.find(matricule);
  }

  @Put('users/:matricule')
  upsert(@Param('matricule') matricule: string, @Body() body: Payload) {
    return this.people.upsert(matricule, body);
  }

  @Patch('users/:matricule/status')
  setActive(@Param('matricule') matricule: string, @Body() body: Payload) {
    return this.people.setActive(matricule, body?.active);
  }
}

// Browser -> this API: a ticket signed by the portal opens the same session as the sign-in screen.
@Public()
@UseFilters(KitErrorFilter)
@Controller('lbh-box/v1')
export class LbhBoxSsoController {
  private readonly logger = new Logger('LbhBox');

  constructor(
    private readonly people: LbhBoxService,
    private readonly auth: AuthService,
    private readonly config: LbhBoxConfig,
    private readonly replay: ReplayGuard,
  ) {}

  @Post('sso')
  async signOn(@Body() body: Payload, @Req() req: Request, @Res() res: Response) {
    const { appKey, publicKey, webUrl } = this.config;
    if (!this.config.configured) throw new KitError('UNKNOWN_KEY', 'LBH-BOX integration is not configured');
    try {
      const claims = verifyTicket(typeof body?.ticket === 'string' ? body.ticket : '', publicKey, appKey, this.replay);
      const user = await this.people.accountFor(claims.sub);
      const { token } = await this.auth.openSession(user);
      this.auth.setSessionCookie(req, res, token);
      const asked = claims.redirect ?? (typeof body?.redirect === 'string' ? body.redirect : undefined);
      this.logger.log(`sso ${user.matricule}: session opened`);
      res.redirect(303, `${webUrl}${user.mustChangePassword ? ACCOUNT_PAGE : safeRedirectPath(asked, HOME_PAGE)}`);
    } catch (err) {
      const code = err instanceof KitError ? err.code : SERVER_ERROR;
      if (err instanceof KitError) this.logger.warn(`sso refused: ${code}`);
      else this.logger.error(`sso failed: ${(err as Error).message}`, (err as Error).stack);
      res.redirect(303, `${webUrl}${LOGIN_PAGE}?${SSO_ERROR_PARAM}=${code}`);
    }
  }
}

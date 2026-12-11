import { Injectable } from '@nestjs/common';
import { AppConfig } from '../config/app-config';

const optional = (name: string) => process.env[name] || '';

/**
 * The integration's own settings, all optional, read once at startup. They live here rather than in
 * AppConfig so the integration adds to the application without changing its configuration file.
 */
@Injectable()
export class LbhBoxConfig {
  /** This application's key in the portal: expected x-lbhbox-key-id and ticket audience. */
  readonly appKey = optional('LBHBOX_APP_KEY');
  readonly secret = optional('LBHBOX_SECRET');
  /** PEM on one line in .env, with \n between its lines. */
  readonly publicKey = optional('LBHBOX_PUBLIC_KEY').replace(/\\n/g, '\n');
  /** Where the browser is sent after sign-on; the dashboard's address unless said otherwise. */
  readonly webUrl: string;

  constructor(app: AppConfig) {
    this.webUrl = (optional('LBHBOX_WEB_URL') || app.webUrl).replace(/\/+$/, '');
  }

  /** The integration answers only when the three values that identify the portal are set. */
  get configured(): boolean {
    return Boolean(this.appKey && this.secret && this.publicKey);
  }
}

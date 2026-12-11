import { Injectable } from '@nestjs/common';
import path from 'node:path';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name} (see api/.env.example)`);
  return value;
}

const optional = (name: string, fallback = '') => process.env[name] || fallback;

// The Débordement extract production reads: defaults so the API works without the variables set.
const DEBORDEMENT_DEFAULT_SPREADSHEET_ID = '1NqJ7jzKaLEQLd7goUcyUcuhXmT7c0KWARtQjBpXmXnk';
const DEBORDEMENT_DEFAULT_TAB = 'Extract_Debordement_IB';
// The B2B agents' call log, sheet "Historique Appels – Référence" (read-only, same service account).
const B2B_CALLS_DEFAULT_SPREADSHEET_ID = '1xjSJ79ASmh7Ya72Rw16vnlWpZ395Yd3cAc_XJpai-CM';
const B2B_CALLS_DEFAULT_TAB = 'Appels';

// Every setting the API reads from the environment, validated once at startup.
@Injectable()
export class AppConfig {
  readonly port = Number(optional('PORT', '4100'));
  /** 127.0.0.1 in production: only the reverse proxy (Apache) reaches the API. */
  readonly host = optional('HOST', '0.0.0.0');
  readonly timeZone = optional('APP_TIMEZONE', 'Africa/Tunis');
  readonly webUrl = optional('WEB_URL', 'http://localhost:3000');
  readonly jwtSecret = required('JWT_SECRET');
  readonly robotApiKey = required('ROBOT_API_KEY');
  readonly sessionCookie = 'pp_session';
  readonly sessionHours = 12;

  readonly debordement = {
    enabled: optional('DEBORDEMENT_ENABLED', 'true') === 'true',
    spreadsheetId: optional('DEBORDEMENT_SPREADSHEET_ID', DEBORDEMENT_DEFAULT_SPREADSHEET_ID),
    tab: optional('DEBORDEMENT_SHEET_TAB', DEBORDEMENT_DEFAULT_TAB),
    credentialsFile: optional('DEBORDEMENT_GOOGLE_CREDENTIALS'),
    credentialsDirectory: path.resolve(__dirname, '../../../google_api'),
  };

  readonly b2bCalls = {
    enabled: optional('B2B_CALLS_ENABLED', 'true') === 'true',
    spreadsheetId: optional('B2B_CALLS_SPREADSHEET_ID', B2B_CALLS_DEFAULT_SPREADSHEET_ID),
    tab: optional('B2B_CALLS_SHEET_TAB', B2B_CALLS_DEFAULT_TAB),
    credentialsFile: optional('B2B_CALLS_GOOGLE_CREDENTIALS', optional('DEBORDEMENT_GOOGLE_CREDENTIALS')),
    credentialsDirectory: path.resolve(__dirname, '../../../google_api'),
  };

  readonly smtp = {
    host: optional('SMTP_HOST'),
    port: Number(optional('SMTP_PORT', '587')),
    secure: optional('SMTP_SECURE', 'false') === 'true',
    user: optional('SMTP_USER'),
    password: optional('SMTP_PASSWORD'),
    from: optional('MAIL_FROM', 'Point Prod <no-reply@example.com>'),
  };
}

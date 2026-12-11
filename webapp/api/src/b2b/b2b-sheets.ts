import { Injectable } from '@nestjs/common';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { GoogleAuth } from 'google-auth-library';
import { AppConfig } from '../config/app-config';
import { B2bCallRecord, parseB2bCalls } from './b2b-calls-parser';

/** A cold sheet can take ~30 s to answer (see debordement-sheets.ts); two attempts fit the proxy's 120 s. */
const READ_TIMEOUT_MS = 45_000;

/** Reads the B2B call log with the backend service account (Sheets read-only scope). */
@Injectable()
export class B2bSheetsReader {
  constructor(private readonly config: AppConfig) {}

  async read(): Promise<B2bCallRecord[]> {
    const settings = this.config.b2bCalls;
    let keyFile = settings.credentialsFile;
    if (!keyFile) {
      const files = (await readdir(settings.credentialsDirectory).catch(() => [])).filter((name) => name.endsWith('.json'));
      if (files.length !== 1) throw new Error('Appels B2B : configurez B2B_CALLS_GOOGLE_CREDENTIALS (un seul fichier JSON attendu dans google_api)');
      keyFile = path.join(settings.credentialsDirectory, files[0]);
    }
    const auth = new GoogleAuth({ keyFile, scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
    const range = encodeURIComponent(`'${settings.tab.replace(/'/g, "''")}'!A:AZ`);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(settings.spreadsheetId)}/values/${range}`;
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await auth.request<{ values?: unknown[][] }>({ url, params: { valueRenderOption: 'FORMATTED_VALUE' }, timeout: READ_TIMEOUT_MS, retry: false });
        return parseB2bCalls(response.data.values ?? []);
      } catch (error) {
        const status = (error as { response?: { status?: number } }).response?.status;
        const temporary = status === undefined || status === 408 || status === 429 || status >= 500;
        if ((error as Error).message?.startsWith('Appels B2B')) throw error;
        if (attempt === 1 && temporary) { await delay(1000); continue; }
        // No cause attached: Google errors can carry request headers and OAuth assertions.
        throw new Error(`Appels B2B : ${message(status)}${attempt > 1 ? ' après 2 tentatives' : ''}`);
      }
    }
  }
}

function message(status?: number) {
  if (status === 401) return 'identifiants Google refusés (HTTP 401)';
  if (status === 403) return 'accès refusé à la feuille (HTTP 403) : partagez-la en lecture avec le compte de service';
  if (status === 404) return 'feuille introuvable (HTTP 404)';
  if (status === 429) return 'quota Google Sheets dépassé (HTTP 429)';
  if (status && status >= 500) return `Google Sheets indisponible (HTTP ${status})`;
  return 'lecture Google Sheets impossible';
}

import { Injectable } from '@nestjs/common';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { GoogleAuth } from 'google-auth-library';
import { AppConfig } from '../config/app-config';
import { DebordementRecord, parseDebordement } from './debordement-parser';
import { requestDebordementSheet } from './debordement-sheets-request';

/**
 * The Débordement sheet answers slowly when it has not been read for a while: 32.5 s measured on
 * 12 November 2026 (0.6 s once warm). Robot runs are about an hour apart, so most reads are cold and
 * the former 25 s limit failed them all. Two attempts still fit the 120 s proxy limit of the ingest call.
 */
export const SHEETS_READ_TIMEOUT_MS = 45_000;
export const SHEETS_READ_HARD_LIMIT_MS = 48_000;

@Injectable()
export class DebordementSheetsReader {
  constructor(private readonly config: AppConfig) {}

  /** Backend-only service account, restricted to Sheets read access. */
  async read(): Promise<DebordementRecord[]> {
    const settings = this.config.debordement;
    let keyFile = settings.credentialsFile;
    if (!keyFile) {
      const files = (await readdir(settings.credentialsDirectory).catch(() => [])).filter(name => name.endsWith('.json'));
      if (files.length !== 1) throw new Error('Débordement : configurez DEBORDEMENT_GOOGLE_CREDENTIALS (un seul fichier JSON attendu dans google_api)');
      keyFile = path.join(settings.credentialsDirectory, files[0]);
    }
    const auth = new GoogleAuth({ keyFile, scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
    const range = encodeURIComponent(`'${settings.tab.replace(/'/g, "''")}'!A:Z`);
    const values = await requestDebordementSheet(async () => {
      let timeout: NodeJS.Timeout | undefined;
      const controller = new AbortController();
      try {
        const response = await Promise.race([
          auth.request<{ values?: unknown[][] }>({
            url: `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(settings.spreadsheetId)}/values/${range}`,
            params: { valueRenderOption: 'UNFORMATTED_VALUE' }, timeout: SHEETS_READ_TIMEOUT_MS, retry: false, signal: controller.signal,
          }),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => {
              reject(Object.assign(new Error('délai de lecture dépassé'), { code: 'DEBORDEMENT_TIMEOUT' }));
              controller.abort();
            }, SHEETS_READ_HARD_LIMIT_MS);
          }),
        ]);
        return response.data.values ?? [];
      } finally {
        clearTimeout(timeout);
      }
    });
    return parseDebordement(values);
  }
}

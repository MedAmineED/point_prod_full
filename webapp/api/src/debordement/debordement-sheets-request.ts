import { setTimeout as delay } from 'node:timers/promises';

const NETWORK_ERRORS = new Set(['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'ENOTFOUND', 'ECONNREFUSED', 'EPIPE', 'UND_ERR_CONNECT_TIMEOUT', 'DEBORDEMENT_TIMEOUT']);

function failure(error: unknown) {
  const value = error as { code?: string; name?: string; cause?: { code?: string }; error?: { code?: string; name?: string; type?: string }; response?: { status?: number } } | null;
  const status = value?.response?.status;
  const code = value?.code ?? value?.cause?.code ?? value?.error?.code;
  // Gaxios 6 wraps node-fetch timeouts under .error, without a top-level code.
  const wrappedTimeout = value?.error?.type === 'request-timeout' || value?.error?.type === 'body-timeout';
  const network = NETWORK_ERRORS.has(code ?? '') || wrappedTimeout || value?.name === 'AbortError' || value?.name === 'TimeoutError' || value?.error?.name === 'AbortError';
  const temporary = network || status === 408 || status === 429 || (typeof status === 'number' && status >= 500 && status <= 599);
  let message = 'lecture Google Sheets impossible';
  if (status === 401) message = 'identifiants Google refusés (HTTP 401)';
  else if (status === 403) message = 'accès Google Sheets refusé (HTTP 403)';
  else if (status === 404) message = 'feuille Google Sheets introuvable (HTTP 404)';
  else if (status === 429) message = 'quota Google Sheets temporairement dépassé (HTTP 429)';
  else if (typeof status === 'number' && status >= 500 && status <= 599) message = `Google Sheets indisponible (HTTP ${status})`;
  else if (status === 408 || network) message = 'connexion Google Sheets interrompue ou délai dépassé';
  else if (typeof status === 'number' && status >= 400 && status < 500) message = `requête Google Sheets refusée (HTTP ${status})`;
  else if (code === 'ENOENT' || code === 'EACCES') message = 'fichier d’identifiants Google inaccessible';
  return { temporary, message };
}

/** Retry one transient read failure, never authentication failures or unknown errors. */
export async function requestDebordementSheet<T>(request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (error) {
      const info = failure(error);
      if (attempt === 1 && info.temporary) {
        await delay(1000);
        continue;
      }
      // Do not attach a cause: Google errors may contain request headers and OAuth assertions.
      throw new Error(`Débordement : ${info.message}${attempt > 1 ? ' après 2 tentatives' : ''}`);
    }
  }
}

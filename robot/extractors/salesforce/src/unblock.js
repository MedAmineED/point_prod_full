import { ROOT } from './config.js';
import { signinGuard } from './auth/signinGuard.js';
import { log } from '@sales-automation/shared/log';

// Allows Salesforce sign-ins again after a failure blocked them (see auth/signinGuard.js).
const guard = signinGuard(ROOT);
const block = await guard.blocked();
if (await guard.unblock()) {
  log.info(`salesforce: sign-ins allowed again (was blocked since ${block?.at ?? '?'}: ${block?.error ?? '?'})`);
} else {
  log.info('salesforce: sign-ins were not blocked, nothing to do');
}

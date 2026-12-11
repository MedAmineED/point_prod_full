// Checks the SMTP settings of api/.env and sends a sample email; no database needed.
//   node --env-file=.env dist/scripts/test-mail.js you@example.com
import { AppConfig } from '../config/app-config';
import { createTransport } from '../mail/mail.service';
import { renderHtml, renderText } from '../mail/mail.template';
import type { Notification } from '../mail/mail.service';

async function main() {
  const to = process.argv[2];
  if (!to) throw new Error('Usage: node --env-file=.env dist/scripts/test-mail.js you@example.com');
  const config = new AppConfig();
  const transport = createTransport(config.smtp);
  if (!transport) throw new Error('SMTP_HOST is empty in api/.env');

  await transport.verify();
  console.log(`SMTP OK: ${config.smtp.host}:${config.smtp.port}`);

  const sample: Notification = {
    event: 'runSucceeded',
    tone: 'ok',
    subject: '[Point Prod] Email de test',
    title: 'Email de test',
    lead: 'Si vous lisez ce message, la configuration SMTP de Point Prod fonctionne.',
    facts: [['Serveur', config.smtp.host]],
    link: config.webUrl,
  };
  const now = new Date();
  const info = await transport.sendMail({
    from: config.smtp.from,
    to,
    subject: sample.subject,
    html: renderHtml(sample, now, config.timeZone),
    text: renderText(sample, now, config.timeZone),
  });
  console.log(`Sent to ${to}: ${info.response}`);
}

main().catch((err) => {
  console.error(`FAILED: ${err.message}`);
  process.exitCode = 1;
});

import { Global, Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { AppConfig } from '../config/app-config';
import { NotificationEvent, RECIPIENT_COLUMN } from '../config/notifications';
import { PrismaService } from '../prisma/prisma.service';
import { renderHtml, renderText } from './mail.template';

export interface NotificationSource {
  name: string;
  status: 'success' | 'failed';
  rows?: number;
  error?: string;
}

export interface NotificationKpi {
  label: string;
  value: string;
  level: 'good' | 'warn' | 'bad' | null;
}

/** Cells are already formatted; the first column is left aligned, the others right aligned. */
export interface NotificationTable {
  columns: string[];
  rows: string[][];
  totals: string[];
  /** Index of the column that decides the ranking. */
  mainColumn?: number;
  /** Rows without a score on that column, by row index. */
  quietRows?: number[];
  cellLevels?: ('good' | 'warn' | 'bad' | null)[][];
  totalLevels?: ('good' | 'warn' | 'bad' | null)[];
  /** Headings over runs of related columns ("Leads", "Clients"), by first and last column index. */
  columnGroups?: { label: string; first: number; last: number }[];
  /** The indicator color of each column, as the web's table shows it; null for a text column. */
  columnTones?: (string | null)[];
}

/** One ranking of the point prod email; several sit side by side when the screen allows it. */
export interface NotificationList {
  title: string;
  meta: string;
  /** The list's totals, shown in its header; the main one stands out. */
  stats: { label: string; value: string; main?: boolean; level?: 'good' | 'warn' | 'bad' | null }[];
  table: NotificationTable;
}

export interface Notification {
  event: NotificationEvent;
  /** Required by activity notices; omitted only for generic test mail. */
  activitySlug?: string;
  subject: string;
  title: string;
  /** Short status line under the title. */
  lead?: string;
  facts: [string, string | number][];
  tone: 'ok' | 'warn' | 'error' | 'info';
  /** Status band text; defaults to the name of the tone, null removes the band. */
  label?: string | null;
  /** What the reader should do about it. */
  action?: string;
  sources?: NotificationSource[];
  /** Totals shown as tiles above the KPIs. */
  summary?: { label: string; value: string; level?: 'good' | 'warn' | 'bad' | null }[];
  kpis?: NotificationKpi[];
  lists?: NotificationList[];
  link?: string;
  linkLabel?: string;
}

export function createTransport(smtp: AppConfig['smtp']): Transporter | null {
  if (!smtp.host) return null;
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined,
  });
}

@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger('Mail');
  private readonly transport: Transporter | null;

  constructor(
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
  ) {
    this.transport = createTransport(config.smtp);
  }

  /** Bad SMTP settings show up in the log at startup instead of at the first incident. */
  onModuleInit() {
    if (!this.transport) return void this.logger.warn('SMTP_HOST is empty: emails are only written to this log');
    this.transport.verify().then(
      () => this.logger.log(`SMTP OK: ${this.config.smtp.host}:${this.config.smtp.port}`),
      (err: Error) => this.logger.error(`SMTP not working (${this.config.smtp.host}:${this.config.smtp.port}): ${err.message}`),
    );
  }

  /** Emails everyone configured for the event; never throws (a mail problem must not fail a run). */
  async notify(notification: Notification): Promise<void> {
    try {
      const to = await this.recipients(notification.event, notification.activitySlug);
      if (to.length === 0) return void this.logger.warn(`No recipient for "${notification.subject}"`);
      if (!this.transport) {
        this.logger.log(`[no SMTP] to ${to.join(', ')}: ${notification.subject} | ${notification.lead}`);
        return;
      }
      const now = new Date();
      await this.transport.sendMail({
        from: this.config.smtp.from,
        to,
        subject: notification.subject,
        html: renderHtml(notification, now, this.config.timeZone),
        text: renderText(notification, now, this.config.timeZone),
      });
    } catch (err) {
      this.logger.error(`Could not send "${notification.subject}": ${(err as Error).message}`);
    }
  }

  private async recipients(event: NotificationEvent, activitySlug?: string): Promise<string[]> {
    const recipients = await this.prisma.notificationRecipient.findMany({ where: { [RECIPIENT_COLUMN[event]]: true }, select: { email: true, activitySlugs: true } });
    return recipients.filter(({ activitySlugs: scope }) => {
      if (scope === null) return true;
      // Malformed persisted data fails closed, even when it contains a matching slug.
      return Boolean(activitySlug) && Array.isArray(scope) && scope.length <= 100 && scope.every(slug => typeof slug === 'string' && slug.length > 0 && slug.length <= 100)
        && scope.includes(activitySlug!);
    }).map((r) => r.email);
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}

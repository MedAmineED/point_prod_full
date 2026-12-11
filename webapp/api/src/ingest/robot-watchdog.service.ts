import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { RunStatus } from '@prisma/client';
import { AppConfig } from '../config/app-config';
import { ROBOT_WATCH } from '../config/notifications';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { IngestService } from './ingest.service';

const MINUTE = 60_000;
/** Runs older than this are closed without an email: nobody can act on them any more. */
const EMAIL_STALE_RUNS_FOR_MS = 24 * 60 * MINUTE;

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

function minutesOfDay(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return get('hour') * 60 + get('minute');
}

/** True when a run should have started by now: inside the watch hours and quiet for too long. */
export function isSilent(lastStartedAt: Date, now: Date, timeZone: string, watch = ROBOT_WATCH): boolean {
  const current = minutesOfDay(now, timeZone);
  if (current < toMinutes(watch.from) || current > toMinutes(watch.to)) return false;
  // Yesterday's last run must not count against this morning before the first run was due.
  if (current - toMinutes(watch.from) <= watch.maxSilenceMinutes) return false;
  return now.getTime() - lastStartedAt.getTime() > watch.maxSilenceMinutes * MINUTE;
}

@Injectable()
export class RobotWatchdogService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('RobotWatchdog');
  private timer?: NodeJS.Timeout;
  /** Per activity, the last run already reported as silence, so that one outage gives one email. */
  private readonly reported = new Map<number, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly ingest: IngestService,
    private readonly mail: MailService,
    private readonly config: AppConfig,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.check(), ROBOT_WATCH.checkEveryMinutes * MINUTE);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async check(now = new Date()): Promise<void> {
    try {
      await this.closeDeadRuns(now);
      await this.reportSilence(now);
    } catch (err) {
      this.logger.error(`Check failed: ${(err as Error).message}`);
    }
  }

  private async closeDeadRuns(now: Date) {
    const dead = await this.prisma.ingestionRun.findMany({
      where: { status: RunStatus.RUNNING, startedAt: { lt: new Date(now.getTime() - ROBOT_WATCH.maxRunMinutes * MINUTE) } },
      select: { id: true, startedAt: true },
    });
    for (const run of dead) {
      const message = `Le run n'a pas abouti après ${ROBOT_WATCH.maxRunMinutes} minutes : le robot s'est probablement arrêté en cours de route.`;
      if (now.getTime() - run.startedAt.getTime() < EMAIL_STALE_RUNS_FOR_MS) {
        await this.ingest.failRun(run.id, { message });
      } else {
        await this.prisma.ingestionRun.update({ where: { id: run.id }, data: { status: RunStatus.FAILED, finishedAt: now, message } });
      }
    }
  }

  private async reportSilence(now: Date) {
    // Activities that never had a run have no robot yet, so there is nothing to miss.
    const activities = await this.prisma.activity.findMany({
      where: { runs: { some: {} } },
      include: { runs: { orderBy: { startedAt: 'desc' }, take: 1 } },
    });
    for (const activity of activities) {
      const last = activity.runs[0];
      if (!isSilent(last.startedAt, now, this.config.timeZone) || this.reported.get(activity.id) === last.id) continue;
      this.reported.set(activity.id, last.id);
      const lastStart = new Intl.DateTimeFormat('fr-FR', { timeZone: this.config.timeZone, dateStyle: 'short', timeStyle: 'short' }).format(last.startedAt);
      await this.mail.notify({
        event: 'robotIncident',
        activitySlug: activity.slug,
        tone: 'error',
        label: 'Incident',
        subject: `[Point Prod] Incident : le robot ${activity.name} ne tourne plus`,
        title: 'Le robot ne tourne plus',
        lead: `Aucune extraction ${activity.name} n'a démarré depuis ${ROBOT_WATCH.maxSilenceMinutes} minutes. Le point prod n'est plus mis à jour.`,
        action: `vérifier que la machine du robot est allumée, que la session est ouverte, puis consulter la tâche planifiée et robot.log.`,
        facts: [['Dernier démarrage', lastStart], ['Dernier run', `#${last.id}`], ['Machine', last.host ?? '—']],
        link: `${this.config.webUrl}/runs?activity=${encodeURIComponent(activity.slug)}`,
        linkLabel: 'Voir les runs',
      });
    }
  }
}

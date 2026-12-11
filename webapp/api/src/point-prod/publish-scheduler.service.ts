import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PublishMode } from '@prisma/client';
import { AppConfig } from '../config/app-config';
import { PrismaService } from '../prisma/prisma.service';
import { PointProdService } from './point-prod.service';
import { scheduledSlotDecision, storedTimes } from './publish-schedule';

const MINUTE = 60_000;

/**
 * Publishes the point prod of the activities set to "at chosen times" (Gestion → Activités): at each
 * chosen time of a production day, the latest figures, within the minute. A time missed while the API
 * was down is caught up when it is back; a failed publication is retried every minute. A time that
 * cannot publish (nothing received today) or fails is journaled once. Manual and automatic
 * activities are left alone here.
 */
@Injectable()
export class PublishSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('PublishScheduler');
  private timer?: NodeJS.Timeout;
  /** "activityId:day:slot" already journaled as not published or failed, so the journal says it once. */
  private readonly noted = new Set<string>();
  private notedDay = '';

  constructor(
    private readonly prisma: PrismaService,
    private readonly pointProd: PointProdService,
    private readonly config: AppConfig,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), MINUTE);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async tick(now = new Date()): Promise<string[]> {
    const published: string[] = [];
    try {
      const today = this.pointProd.today();
      if (today !== this.notedDay) {
        this.noted.clear();
        this.notedDay = today;
      }
      const activities = await this.prisma.activity.findMany({ where: { active: true, publishMode: PublishMode.SCHEDULED } });
      for (const activity of activities) {
        const decision = scheduledSlotDecision(storedTimes(activity.publishTimes), await this.pointProd.dayState(activity.id, today), now, this.config.timeZone);
        if (!decision) continue;
        const key = `${activity.id}:${today}:${decision.slot}`;
        const trigger = `heure programmée ${decision.slot}`;
        if (decision.action === 'no-data') {
          if (!this.noted.has(key)) {
            this.noted.add(key);
            await this.pointProd.journalNotPublished(activity, trigger, 'aucune donnée reçue du robot aujourd’hui ; publié dès qu’elle arrive');
          }
          continue;
        }
        if (await this.pointProd.publishAutomatically(activity, trigger, !this.noted.has(key))) published.push(activity.slug);
        else this.noted.add(key);
      }
    } catch (err) {
      this.logger.error(`Check failed: ${(err as Error).message}`);
    }
    return published;
  }
}

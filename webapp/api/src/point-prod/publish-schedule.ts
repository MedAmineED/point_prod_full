import { BadRequestException } from '@nestjs/common';
import { PointProdStatus, PublishMode } from '@prisma/client';
import { addDays, minutesOfDayIn, todayIn } from '../common/dates';

/** Production days: Monday to Saturday. Nothing is published automatically on Sunday. */
export const PRODUCTION_DAYS = [1, 2, 3, 4, 5, 6];
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** 0 (Sunday) to 6 (Saturday) for a "YYYY-MM-DD" day. */
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** Whether `now`, in the business time zone, is a production day. */
export function isProductionDay(timeZone: string, now = new Date()): boolean {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(now);
  return PRODUCTION_DAYS.includes(WEEKDAY.indexOf(name));
}

/** At most one publication an hour or so is plenty; more would flood the "point prod" emails. */
export const MAX_PUBLISH_TIMES = 12;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** The times as stored: valid "HH:MM", without duplicates, in order. */
export function normalizeTimes(times: unknown): string[] {
  if (!Array.isArray(times)) throw new BadRequestException('Les heures doivent être une liste');
  const clean = [...new Set(times.map((t) => String(t).trim()))];
  const wrong = clean.find((t) => !HHMM.test(t));
  if (wrong !== undefined) throw new BadRequestException(`Heure invalide : « ${wrong} » (format HH:MM)`);
  if (clean.length > MAX_PUBLISH_TIMES) throw new BadRequestException(`${MAX_PUBLISH_TIMES} heures au plus`);
  return clean.sort();
}

/** What an activity row holds, read safely (the JSON column may be anything). */
export function storedTimes(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((t): t is string => typeof t === 'string' && HHMM.test(t)).sort() : [];
}

/** The latest chosen time already reached today, if any. */
export function dueSlot(times: string[], nowMinutes: number): string | null {
  return [...times].reverse().find((t) => toMinutes(t) <= nowMinutes) ?? null;
}

/** The next chosen time still to come today, if any. */
export function nextSlot(times: string[], nowMinutes: number): string | null {
  return times.find((t) => toMinutes(t) > nowMinutes) ?? null;
}

export interface DayState {
  status: PointProdStatus;
  lastDataAt: Date | null;
  publishedAt: Date | null;
  changedSincePublish: boolean;
}

/**
 * Something to publish after a robot run (automatic mode): data exists, and it was never published or
 * its figures changed since (robot or admin). Unchanged runs do not republish the same email.
 */
export function hasNews(day: DayState | null): boolean {
  if (!day?.lastDataAt) return false;
  if (day.status !== PointProdStatus.PUBLISHED || !day.publishedAt) return true;
  return day.changedSincePublish;
}

export interface SlotDecision {
  /** The chosen time that is due. */
  slot: string;
  /** publish: the day has data; no-data: nothing received yet today, so nothing to publish (journaled). */
  action: 'publish' | 'no-data';
}

/**
 * What the scheduler does now. Every chosen time of a production day publishes the latest figures,
 * new or not, once: unless someone (or the scheduler) already published at or after that time today.
 * A time missed while the API was down is caught up as soon as it is back.
 */
export function scheduledSlotDecision(times: string[], day: DayState | null, now: Date, timeZone: string): SlotDecision | null {
  if (!isProductionDay(timeZone, now)) return null;
  const slot = dueSlot(times, minutesOfDayIn(timeZone, now));
  if (!slot) return null;
  const published = day?.publishedAt;
  if (published && todayIn(timeZone, published) === todayIn(timeZone, now) && minutesOfDayIn(timeZone, published) >= toMinutes(slot)) return null;
  return { slot, action: day?.lastDataAt ? 'publish' : 'no-data' };
}

export interface PublishingView {
  mode: PublishMode;
  times: string[];
  /** Days of the week it applies to (1 = Monday … 6 = Saturday). */
  days: number[];
  /** For SCHEDULED: the next publication time, today or on the next production day. */
  next: { date: string; time: string } | null;
}

/** The next chosen time from `now`: later today if it is a production day, else the first time of the next one. */
export function nextPublication(times: string[], now: Date, timeZone: string): { date: string; time: string } | null {
  if (!times.length) return null;
  const today = todayIn(timeZone, now);
  const later = isProductionDay(timeZone, now) ? nextSlot(times, minutesOfDayIn(timeZone, now)) : null;
  if (later) return { date: today, time: later };
  for (let n = 1; n <= 7; n++) {
    const day = addDays(today, n);
    if (PRODUCTION_DAYS.includes(weekdayOf(day))) return { date: day, time: times[0] };
  }
  return null;
}

export function publishingView(activity: { publishMode: PublishMode; publishTimes: unknown }, now: Date, timeZone: string): PublishingView {
  const times = storedTimes(activity.publishTimes);
  return { mode: activity.publishMode, times, days: PRODUCTION_DAYS, next: activity.publishMode === PublishMode.SCHEDULED ? nextPublication(times, now, timeZone) : null };
}

/** "manuelle" / "à 10:30, 13:00 et 17:00" / "automatique", for the journal. */
export function describePublishing(mode: PublishMode, times: string[]): string {
  if (mode === PublishMode.AUTO) return 'automatique après chaque passage du robot, du lundi au samedi';
  if (mode === PublishMode.SCHEDULED) return `programmée du lundi au samedi à ${times.length > 1 ? `${times.slice(0, -1).join(', ')} et ${times.at(-1)}` : times[0]}`;
  return 'manuelle';
}

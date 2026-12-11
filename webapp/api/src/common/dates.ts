import { BadRequestException } from '@nestjs/common';

// Days are handled as "YYYY-MM-DD" strings in the business time zone and stored as DATE columns (UTC midnight).
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function toDbDate(day: string): Date {
  if (!DAY.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) {
    throw new BadRequestException(`Invalid date "${day}", expected YYYY-MM-DD`);
  }
  return new Date(`${day}T00:00:00.000Z`);
}

export const fromDbDate = (date: Date): string => date.toISOString().slice(0, 10);

export function addDays(day: string, days: number): string {
  const date = toDbDate(day);
  date.setUTCDate(date.getUTCDate() + days);
  return fromDbDate(date);
}

export function dayRange(from: string, to: string, maxDays = 62): string[] {
  const days: string[] = [];
  for (let day = from; day <= to && days.length < maxDays; day = addDays(day, 1)) days.push(day);
  return days;
}

/** Minutes since midnight in the business time zone (13:05 → 785). */
export function minutesOfDayIn(timeZone: string, now = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return get('hour') * 60 + get('minute');
}

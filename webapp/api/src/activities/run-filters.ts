import { BadRequestException } from '@nestjs/common';
import { Prisma, RunStatus } from '@prisma/client';

interface RunQuery {
  activity?: unknown;
  status?: unknown;
  from?: unknown;
  to?: unknown;
  limit?: unknown;
  after?: unknown;
}

function text(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value) throw new BadRequestException(`Invalid ${name}`);
  return value;
}

function positiveInteger(value: unknown, name: string): number | undefined {
  const raw = text(value, name);
  if (raw === undefined) return undefined;
  const number = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(number)) throw new BadRequestException(`Invalid ${name}`);
  return number;
}

function day(value: unknown, name: string): string | undefined {
  const raw = text(value, name);
  if (raw === undefined) return undefined;
  const date = new Date(`${raw}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
    throw new BadRequestException(`Invalid ${name}, expected YYYY-MM-DD`);
  }
  return raw;
}

/** Convert a business midnight to its UTC instant, using the configured IANA time zone. */
function midnight(day: string, timeZone: string): Date {
  const wanted = Date.parse(`${day}T00:00:00Z`);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  let instant = wanted;
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
    const local = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
    instant += wanted - local;
  }
  return new Date(instant);
}

export function runFilters(query: RunQuery, timeZone = 'Africa/Tunis'): { where: Prisma.IngestionRunWhereInput; take: number; after?: number } {
  const activity = text(query.activity, 'activity');
  const status = text(query.status, 'status');
  if (activity && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(activity)) throw new BadRequestException('Invalid activity');
  if (status && !Object.values(RunStatus).includes(status as RunStatus)) throw new BadRequestException('Invalid status');
  const from = day(query.from, 'from');
  const to = day(query.to, 'to');
  if (from && to && from > to) throw new BadRequestException('The start date must precede the end date');
  const where: Prisma.IngestionRunWhereInput = {
    ...(activity ? { activity: { slug: activity } } : {}),
    ...(status ? { status: status as RunStatus } : {}),
  };
  if (from || to) {
    const next = to ? new Date(`${to}T00:00:00Z`) : undefined;
    next?.setUTCDate(next.getUTCDate() + 1);
    where.startedAt = {
      ...(from ? { gte: midnight(from, timeZone) } : {}),
      ...(next ? { lt: midnight(next.toISOString().slice(0, 10), timeZone) } : {}),
    };
  }
  return { where, take: Math.min(positiveInteger(query.limit, 'limit') ?? 30, 200), after: positiveInteger(query.after, 'after') };
}

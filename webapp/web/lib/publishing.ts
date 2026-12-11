import type { Publishing } from './types';

/** "10:30, 13:00 et 17:00". */
export const timesList = (times: string[]) => (times.length > 1 ? `${times.slice(0, -1).join(', ')} et ${times.at(-1)}` : times[0] ?? '');

/** Short wording of the setting, for the activity card. */
export function publishingLabel(p: Publishing): string {
  if (p.mode === 'AUTO') return 'Automatique, du lundi au samedi';
  if (p.mode === 'SCHEDULED') return `Du lundi au samedi à ${timesList(p.times)}`;
  return 'Manuelle';
}

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

/** "aujourd’hui à 13:00", "demain à 10:30", "lundi 16/11 à 10:30". */
export function nextLabel(next: { date: string; time: string }, today: string): string {
  const tomorrow = new Date(`${today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (next.date === today) return `aujourd’hui à ${next.time}`;
  if (next.date === tomorrow.toISOString().slice(0, 10)) return `demain à ${next.time}`;
  const [, m, d] = next.date.split('-');
  return `${WEEKDAYS[new Date(`${next.date}T12:00:00Z`).getUTCDay()]} ${d}/${m} à ${next.time}`;
}

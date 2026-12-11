/**
 * Each activity gets its own colour so the screens of one activity never look like another's.
 * The colour follows the activity's position in the list (oldest first), which is stable:
 * new activities take the next colour, existing ones keep theirs.
 */
export const ACCENTS = ['gold', 'teal', 'indigo', 'plum', 'green'] as const;
export type Accent = (typeof ACCENTS)[number];

export function accentOf(slug: string | undefined, slugs: string[]): Accent {
  const index = slug ? slugs.indexOf(slug) : -1;
  return ACCENTS[(index < 0 ? 0 : index) % ACCENTS.length];
}

/** Two letters for an activity tile: "Telco" → "TE", "Conquest Energy" → "CE". */
export function monogram(name: string): string {
  const words = name.split(/[\s-]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
}

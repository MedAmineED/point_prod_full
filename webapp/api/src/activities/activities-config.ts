import { readFileSync } from 'node:fs';
import path from 'node:path';

/** One entry of config/activities.json. */
export interface ActivityConfig {
  slug: string;
  name: string;
  /** Key of its point prod calculation (definitions/registry.ts). */
  definition: string;
  description: string;
  /** Shown as a test activity on the dashboard: figures are not production ones yet. */
  testMode: boolean;
  teams: { slug: string; name: string }[];
}

/** The activities the seed and `activity:register` create; existing rows are never updated from it. */
export function loadActivitiesConfig(): ActivityConfig[] {
  const file = path.join(__dirname, '../../config/activities.json');
  return (JSON.parse(readFileSync(file, 'utf8')) as { activities: ActivityConfig[] }).activities;
}

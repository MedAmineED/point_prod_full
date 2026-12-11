import { PrismaClient } from '@prisma/client';
import { loadActivitiesConfig } from '../activities/activities-config';
import { definitionChoices } from '../activities/definitions/registry';

/**
 * Run explicitly after deployment approval: creates one activity of config/activities.json with its
 * teams, without touching users or the other activities (`npm run activity:register -- <slug>`).
 */
async function main() {
  const slug = process.argv[2];
  const activities = loadActivitiesConfig();
  const entry = activities.find((activity) => activity.slug === slug);
  if (!entry) throw new Error(`Usage: npm run activity:register -- <slug> (one of: ${activities.map((a) => a.slug).join(', ')})`);
  if (!definitionChoices().some((d) => d.key === entry.definition)) throw new Error(`Unknown calculation "${entry.definition}" for ${slug}`);
  const prisma = new PrismaClient();
  try {
    const { teams, ...config } = entry;
    const existing = await prisma.activity.findUnique({ where: { slug } });
    if (existing && existing.definition !== config.definition) {
      throw new Error(`Existing ${slug} activity uses another calculation (${existing.definition}). Review it before registering ${config.name}.`);
    }
    const activity = await prisma.activity.upsert({ where: { slug }, create: config, update: {} });
    for (const team of teams) await prisma.team.upsert({
      where: { activityId_slug: { activityId: activity.id, slug: team.slug } },
      create: { ...team, activityId: activity.id }, update: {},
    });
    console.log(`Ready: ${activity.name} (${activity.slug}), calculation ${activity.definition}; no users or existing teams changed`);
  } finally { await prisma.$disconnect(); }
}
main().catch((error: Error) => { console.error(error.message); process.exitCode = 1; });

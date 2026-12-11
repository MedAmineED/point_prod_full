import { PrismaClient, Role } from '@prisma/client';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { generatePassword, hashPassword, normalizeMatricule } from './common/password';
import { loadActivitiesConfig } from './activities/activities-config';

// Creates the activities of config/activities.json and their teams, then the accounts of config/initial-users.json that do not exist yet.
// Temporary passwords are printed once: hand them over safely; each user replaces theirs at first sign-in.

interface InitialUser {
  matricule: string;
  name: string;
  email: string;
  role: Role;
}

async function main() {
  const prisma = new PrismaClient();

  for (const { teams, ...activity } of loadActivitiesConfig()) {
    const saved = await prisma.activity.upsert({ where: { slug: activity.slug }, create: activity, update: {} }); // Names belong to the admins once created.
    for (const team of teams) {
      await prisma.team.upsert({
        where: { activityId_slug: { activityId: saved.id, slug: team.slug } },
        create: { ...team, activityId: saved.id },
        update: {},
      });
    }
    console.log(`activity ${saved.slug}: ${teams.length} team(s)`);
  }

  const { users } = JSON.parse(readFileSync(path.join(__dirname, '../config/initial-users.json'), 'utf8')) as { users: InitialUser[] };
  const created: string[] = [];
  for (const user of users) {
    const matricule = normalizeMatricule(user.matricule);
    if (await prisma.user.findUnique({ where: { matricule } })) continue;
    const password = generatePassword();
    await prisma.user.create({
      data: { matricule, name: user.name, email: user.email.toLowerCase(), role: user.role, passwordHash: await hashPassword(password), mustChangePassword: true },
    });
    created.push(`  ${user.role.padEnd(11)} ${matricule.padEnd(10)} ${user.name.padEnd(18)} temporary password: ${password}`);
  }
  console.log(created.length ? `\nNew accounts (passwords shown only now):\n${created.join('\n')}` : '\nNo new account.');
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

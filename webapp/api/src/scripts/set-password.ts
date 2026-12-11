import { PrismaClient } from '@prisma/client';
import { generatePassword, hashPassword, normalizeMatricule } from '../common/password';

/**
 * Gives an existing account a new temporary password, printed once (`npm run user:password -- EMP-10016`);
 * the user replaces it at their next sign-in. Meant for local work on a copy of the database.
 */
async function main() {
  const matricule = normalizeMatricule(process.argv[2] ?? '');
  if (!matricule) throw new Error('Usage: npm run user:password -- <matricule>');
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUnique({ where: { matricule } });
    if (!user) throw new Error(`No account with matricule ${matricule}`);
    const password = generatePassword();
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password), mustChangePassword: true } });
    console.log(`${user.name} (${matricule}, ${user.role}) temporary password: ${password}`);
  } finally { await prisma.$disconnect(); }
}
main().catch((error: Error) => { console.error(error.message); process.exitCode = 1; });

// Puts an activity's agents in their teams with their identifiers, from a roster file
// (config/rosters/*.json). Dry run by default: prints what would change; --apply writes it,
// in one transaction. Only the roster's activity is touched: its missing teams are created,
// its matching agents updated, unknown people created. Nothing is deleted.
//   npm run roster:import -- config/rosters/inbound-energy.json [--apply]
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { planRoster, Roster, RosterStep, validateRoster } from '../agents/roster';
import { EmployeesService } from '../employees/employees.service';
import type { PrismaService } from '../prisma/prisma.service';

function describe(step: RosterStep, teams: Map<number, string>): string {
  const what =
    step.kind === 'create' ? `create  ${step.person}  [${teams.get(step.data.teamId)}] ${JSON.stringify({ ...step.data, teamId: undefined })}`
    : step.kind === 'update' ? `update  #${step.agentId} ${step.person}  ${JSON.stringify(step.data.teamId ? { ...step.data, team: teams.get(step.data.teamId) } : step.data)}`
    : `same    #${step.agentId} ${step.person}`;
  return [what, ...step.warnings.map((w) => `          ! ${w}`)].join('\n');
}

async function main() {
  const file = process.argv[2];
  const apply = process.argv.includes('--apply');
  if (!file) throw new Error('Usage: roster:import -- <roster.json> [--apply]');
  const roster = JSON.parse(readFileSync(path.resolve(file), 'utf8')) as Roster;
  const errors = validateRoster(roster);
  if (errors.length) throw new Error(`Invalid roster:\n  ${errors.join('\n  ')}`);

  const prisma = new PrismaClient();
  try {
    const activity = await prisma.activity.findUnique({ where: { slug: roster.activity }, include: { teams: true } });
    if (!activity) throw new Error(`Activity "${roster.activity}" does not exist: register it first`);

    await prisma.$transaction(async (tx) => {
      // Missing teams get temporary ids for the dry run; they are created only with --apply.
      const teamIds = new Map(activity.teams.map((t) => [t.slug, t.id]));
      const teamNames = new Map(activity.teams.map((t) => [t.id, t.name]));
      for (const [i, team] of roster.teams.filter((t) => !teamIds.has(t.slug)).entries()) {
        const id = apply ? (await tx.team.create({ data: { activityId: activity.id, slug: team.slug, name: team.name } })).id : -(i + 1);
        teamIds.set(team.slug, id);
        teamNames.set(id, team.name);
        console.log(`${apply ? 'created' : 'would create'} team ${team.name} (${team.slug})`);
      }

      const everyAgent = await tx.agent.findMany({ select: { id: true, matricule: true, agentEloquant: true, team: { select: { activityId: true } } } });
      const steps = planRoster(roster, {
        agents: await tx.agent.findMany({ where: { team: { activityId: activity.id } } }),
        teamIds,
        employees: new Set((await tx.employee.findMany({ select: { matricule: true } })).map((e) => e.matricule)),
        matriculeOwners: new Map(everyAgent.filter((a) => a.matricule).map((a) => [a.matricule!, a.id])),
        eloquantOwners: new Map(everyAgent.filter((a) => a.agentEloquant).map((a) => [a.agentEloquant!, a.id])),
      });
      steps.forEach((step) => console.log(describe(step, teamNames)));

      const count = (kind: RosterStep['kind']) => steps.filter((s) => s.kind === kind).length;
      const outside = (await tx.agent.findMany({ where: { team: { activityId: activity.id }, deletedAt: null }, select: { id: true, fullName: true } }))
        .filter((a) => !steps.some((s) => s.kind !== 'create' && s.agentId === a.id));
      console.log(`\n${roster.activity}: ${count('create')} to create, ${count('update')} to update, ${count('unchanged')} unchanged, ${steps.filter((s) => s.warnings.length).length} with warnings.`);
      if (outside.length) console.log(`Agents of ${roster.activity} not in the roster (left as they are): ${outside.map((a) => `#${a.id} ${a.fullName}`).join(', ')}`);
      if (!apply) {
        console.log('Dry run: nothing written. Add --apply to write it.');
        return;
      }

      for (const step of steps) {
        if (step.kind === 'create') await tx.agent.create({ data: step.data });
        if (step.kind === 'update') {
          await tx.agent.update({ where: { id: step.agentId }, data: step.data });
          // A corrected matricule replaces the old one on the agent's sales too.
          if (step.data.matricule) await tx.sale.updateMany({ where: { agentId: step.agentId, NOT: { agentMatricule: step.data.matricule } }, data: { agentMatricule: step.data.matricule } });
        }
      }
      // Sales stored before an agent had a matricule get it, as everywhere else.
      await new EmployeesService(prisma as unknown as PrismaService).backfillSales(tx);
      console.log('Applied.');
    }, { timeout: 120_000 });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

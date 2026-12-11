import { Injectable } from '@nestjs/common';
import { Employee, Prisma } from '@prisma/client';
import { AgentMatcher } from '../agents/agent-matcher';
import { PrismaService } from '../prisma/prisma.service';

type Db = Prisma.TransactionClient | PrismaService;

// Employees seen through the agent matcher: work name plays the role of the Salesforce name.
const asMatchable = (e: Employee) => ({ id: 0, matricule: e.matricule, fullName: e.fullName, email: e.email, salesforceName: e.workName });

/** Finds the employee (matricule) behind a name or an email. */
export class EmployeeDirectory {
  private readonly matcher: AgentMatcher<ReturnType<typeof asMatchable>>;

  constructor(employees: Employee[]) {
    this.matcher = new AgentMatcher(employees.map(asMatchable));
  }

  matriculeFor(...values: (string | null | undefined)[]): string | null {
    for (const value of values) {
      if (!value) continue;
      const found = this.matcher.find(value);
      if (found) return found.matricule;
    }
    return null;
  }
}

@Injectable()
export class EmployeesService {
  constructor(private readonly prisma: PrismaService) {}

  async directory(db: Db = this.prisma) {
    return new EmployeeDirectory(await db.employee.findMany());
  }

  /** Gives a matricule to every agent that has none yet, and copies it onto their sales. */
  async linkAgents(db: Db = this.prisma) {
    const directory = await this.directory(db);
    const taken = new Set((await db.agent.findMany({ where: { matricule: { not: null } }, select: { matricule: true } })).map((a) => a.matricule));
    const linked: { agent: string; matricule: string }[] = [];
    for (const agent of await db.agent.findMany({ where: { matricule: null } })) {
      const matricule = directory.matriculeFor(agent.email, agent.fullName, agent.salesforceName);
      if (!matricule || taken.has(matricule)) continue;
      await db.agent.update({ where: { id: agent.id }, data: { matricule } });
      taken.add(matricule);
      linked.push({ agent: agent.fullName, matricule });
    }
    await this.backfillSales(db);
    return linked;
  }

  /** Sales keep the matricule of their agent; fills the ones stored before the agent had it. */
  async backfillSales(db: Db = this.prisma, agentId?: number) {
    const agents = await db.agent.findMany({ where: { matricule: { not: null }, ...(agentId ? { id: agentId } : {}) }, select: { id: true, matricule: true } });
    for (const agent of agents) {
      await db.sale.updateMany({ where: { agentId: agent.id, agentMatricule: null }, data: { agentMatricule: agent.matricule } });
    }
  }
}

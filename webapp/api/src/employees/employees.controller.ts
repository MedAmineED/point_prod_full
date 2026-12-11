import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../auth/auth.decorators';
import { normalizeMatricule } from '../common/password';
import { PrismaService } from '../prisma/prisma.service';

// Lookup in the staff directory, to prefill users and agents from a matricule.
@Roles(Role.SUPERADMIN, Role.ADMIN, Role.OWNER)
@Controller('employees')
export class EmployeesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':matricule')
  async find(@Param('matricule') matricule: string) {
    const employee = await this.prisma.employee.findUnique({ where: { matricule: normalizeMatricule(matricule) } });
    if (!employee) throw new NotFoundException(`No employee with matricule ${normalizeMatricule(matricule)}`);
    return employee;
  }
}

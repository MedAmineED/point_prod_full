// Imports the HR Excel file into the Employee directory, then links agents to their matricule.
//   node --env-file=.env dist/scripts/import-employees.js ../personel.xlsx
// Columns are read by header name (config/employees-import.json); rows without matricule are skipped.
import { PrismaClient } from '@prisma/client';
import ExcelJS from 'exceljs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { normalizeMatricule } from '../common/password';
import { EmployeesService } from '../employees/employees.service';
import type { PrismaService } from '../prisma/prisma.service';

type Field = 'matricule' | 'fullName' | 'workName' | 'email' | 'jobTitle' | 'activity';

const simplify = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

function cellText(value: ExcelJS.CellValue): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') {
    if ('text' in value && value.text) return String(value.text).trim() || null;
    if ('result' in value && value.result !== undefined) return String(value.result).trim() || null;
    if ('richText' in value) return value.richText.map((r) => r.text).join('').trim() || null;
  }
  return String(value).trim() || null;
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: import-employees <file.xlsx>');
  const config = JSON.parse(readFileSync(path.join(__dirname, '../../config/employees-import.json'), 'utf8')) as { columns: Record<Field, string> };

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const sheet = workbook.worksheets[0];
  const headers = (sheet.getRow(1).values as ExcelJS.CellValue[]).map((v) => simplify(cellText(v) ?? ''));
  const index = Object.fromEntries(
    (Object.entries(config.columns) as [Field, string][]).map(([field, header]) => [field, headers.indexOf(simplify(header))]),
  ) as Record<Field, number>;
  if (index.matricule < 0 || index.fullName < 0) {
    throw new Error(`Columns "${config.columns.matricule}" and "${config.columns.fullName}" are required. Found: ${headers.filter(Boolean).join(', ')}`);
  }

  const prisma = new PrismaClient();
  let imported = 0;
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const get = (field: Field) => (index[field] > 0 ? cellText(row.getCell(index[field]).value) : null);
    const matricule = get('matricule');
    const fullName = get('fullName');
    if (!matricule || !fullName) continue;
    const data = { fullName, workName: get('workName'), email: get('email')?.toLowerCase() ?? null, jobTitle: get('jobTitle'), activity: get('activity') };
    await prisma.employee.upsert({ where: { matricule: normalizeMatricule(matricule) }, create: { matricule: normalizeMatricule(matricule), ...data }, update: data });
    imported++;
  }

  const linked = await new EmployeesService(prisma as unknown as PrismaService).linkAgents();
  const withoutMatricule = await prisma.agent.findMany({ where: { matricule: null, deletedAt: null }, select: { fullName: true } });
  console.log(`${imported} employees imported, ${linked.length} agents linked to a matricule.`);
  linked.forEach((l) => console.log(`  ${l.matricule}  ${l.agent}`));
  if (withoutMatricule.length) console.log(`Agents still without matricule: ${withoutMatricule.map((a) => a.fullName).join(', ')}`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

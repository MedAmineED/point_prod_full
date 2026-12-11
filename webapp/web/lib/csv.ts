import type { Column, PointProd, Row, Values } from './types';

// CSV export of the point prod a signed-in user is looking at. It is built in the browser from the
// data the API already sent for that user, so it never holds more than their screen does.
// Excel (French settings) opens it directly: ";" separators, decimal commas, UTF-8 with a BOM.

const SEPARATOR = ';';

/** Quotes a cell when needed, and keeps text that looks like a formula from running in a spreadsheet. */
function cell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A number as Excel reads it in French: plain digits, a comma before the decimals; percents in points. */
function number(value: unknown, column: Pick<Column, 'format' | 'decimals'>): string {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return '';
  const n = Number(value);
  if (column.format === 'percent') return (n * 100).toFixed(column.decimals ?? 1).replace('.', ',');
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

const header = (c: Column) => (c.format === 'percent' ? `${c.label} (%)` : c.label);

export function pointProdCsv(data: PointProd, rows: Row[], totals: Values): string {
  const numeric = data.columns.filter((c) => c.format !== 'text');
  const lines: string[][] = [
    ['Matricule', 'Agent', 'Email', 'Équipe', ...numeric.map(header)],
    ...[...rows]
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
      .map((r) => [r.matricule ?? '', r.name, r.email ?? '', r.teamName, ...numeric.map((c) => number(r[c.key], c))].map((v, i) => (i < 4 ? cell(v) : v))),
    ['', `Total · ${rows.length} agents`, '', '', ...numeric.map((c) => number(totals[c.key], c))].map((v, i) => (i < 4 ? cell(v) : v)),
  ];
  return lines.map((line) => line.join(SEPARATOR)).join('\r\n') + '\r\n';
}

/** File name such as point-prod_telco_2026-12-10_publie.csv (team appended when one is selected). */
export function pointProdFileName(data: PointProd, teamName?: string): string {
  const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  const parts = ['point-prod', data.activity.slug, data.date, data.mode === 'live' ? 'brouillon' : 'publie'];
  if (teamName) parts.push(slugify(teamName));
  return `${parts.join('_')}.csv`;
}

export function downloadCsv(content: string, fileName: string) {
  const blob = new Blob(['﻿', content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

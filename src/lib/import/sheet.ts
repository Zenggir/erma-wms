// Чтение XLSX и CSV
import { rowsFromTable } from './table';
import type { ParsedFile } from './types';

function merge(target: ParsedFile, part: ReturnType<typeof rowsFromTable>) {
  target.rows.push(...part.rows);
  target.warnings.push(...part.warnings);
  target.skippedEmpty += part.skippedEmpty;
  target.skippedSections.push(...part.skippedSections);
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; text?: string; result?: unknown; formula?: string };
    if (o.richText) return o.richText.map((t) => t.text).join('');
    if (o.text !== undefined) return String(o.text);
    if (o.result !== undefined) return String(o.result);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return '';
  }
  return String(v);
}

export async function parseXlsx(data: ArrayBuffer): Promise<ParsedFile> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  const result: ParsedFile = { rows: [], warnings: [], skippedEmpty: 0, skippedSections: [] };
  wb.worksheets.forEach((ws) => {
    const table: string[][] = [];
    ws.eachRow({ includeEmpty: true }, (row) => {
      const vals: string[] = [];
      for (let c = 1; c <= ws.columnCount; c++) vals.push(cellText(row.getCell(c).value).trim());
      table.push(vals);
    });
    if (table.length) {
      merge(result, rowsFromTable(table, { sourceLabel: `Лист «${ws.name}»`, location: '', startLine: result.rows.length }));
    }
  });
  return result;
}

export function parseCsvText(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const delim = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export async function parseCsv(data: ArrayBuffer): Promise<ParsedFile> {
  let text = new TextDecoder('utf-8').decode(data);
  if (text.includes('�')) text = new TextDecoder('windows-1251').decode(data); // старые CSV из Excel
  const result: ParsedFile = { rows: [], warnings: [], skippedEmpty: 0, skippedSections: [] };
  merge(result, rowsFromTable(parseCsvText(text), { sourceLabel: 'CSV', location: '', startLine: 0 }));
  return result;
}

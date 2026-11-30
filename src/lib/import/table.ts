// Превращение «сырой» таблицы (массив строк из ячеек) в строки импорта.
import { parseQuantity } from './quantity';
import type { ImportRow } from './types';

type Field = 'num' | 'name_ru' | 'name_zh' | 'sku' | 'quantity' | 'unit' | 'category' | 'description' | 'location';

const HEADER_RULES: Array<[Field, RegExp]> = [
  ['num', /^(№|n|no|#|п\/п|№\s*п\/п)$/i],
  ['name_zh', /(китай|кит\.|中文|名称|chinese)/i],
  ['sku', /(артикул|арт\.|код|sku|part|каталожн)/i],
  ['quantity', /(кол-?во|количество|кол\.|остаток|qty)/i],
  ['unit', /^(ед\.?|ед\.?\s*изм\.?|единица.*|unit)$/i],
  ['category', /(категор|группа|раздел)/i],
  ['location', /(место|ячейка|стеллаж|полка)/i],
  ['description', /(описан|примеч|характер|комментар)/i],
  ['name_ru', /(наимен|назван|товар|позиция|деталь|запчаст)/i],
];

export type ColumnMap = Partial<Record<Field, number>>;

export function detectHeader(row: string[]): ColumnMap | null {
  const map: ColumnMap = {};
  row.forEach((cell, idx) => {
    const text = cell.trim();
    if (!text || text.length > 40) return;
    for (const [field, re] of HEADER_RULES) {
      if (map[field] === undefined && re.test(text)) { map[field] = idx; break; }
    }
  });
  return map.name_ru !== undefined && (map.quantity !== undefined || map.sku !== undefined) ? map : null;
}

function guessColumns(rows: string[][]): ColumnMap {
  // без заголовка: самая «текстовая» колонка — наименование, колонка с цифрами в начале — количество
  const width = Math.max(...rows.map((r) => r.length), 0);
  let nameCol = 0, nameScore = -1, qtyCol: number | undefined, qtyScore = 0;
  for (let c = 0; c < width; c++) {
    const vals = rows.map((r) => (r[c] ?? '').trim()).filter(Boolean);
    const avgLen = vals.reduce((a, v) => a + v.length, 0) / (vals.length || 1);
    const numeric = vals.filter((v) => /^\d/.test(v)).length;
    if (avgLen > nameScore && numeric < vals.length / 2) { nameScore = avgLen; nameCol = c; }
    if (c !== nameCol && numeric > qtyScore && numeric >= vals.length / 2) { qtyScore = numeric; qtyCol = c; }
  }
  return { name_ru: nameCol, quantity: qtyCol };
}

export interface TableContext {
  sourceLabel: string;          // «Склад Канат, табл. 1»
  location: string;             // место хранения (заголовок над таблицей)
  startLine: number;            // сквозной номер строки
  mergedCells?: Set<string>;    // "r:c" ячеек-продолжений вертикального объединения
  imageCells?: Set<string>;
}

export interface TableResult {
  rows: ImportRow[];
  skippedEmpty: number;
  skippedSections: string[];
  warnings: string[];
}

export function rowsFromTable(table: string[][], ctx: TableContext): TableResult {
  const res: TableResult = { rows: [], skippedEmpty: 0, skippedSections: [], warnings: [] };
  if (!table.length) return res;

  let headerIdx = -1;
  let map: ColumnMap | null = null;
  for (let i = 0; i < Math.min(table.length, 5); i++) {
    map = detectHeader(table[i]);
    if (map) { headerIdx = i; break; }
  }
  if (!map) {
    map = guessColumns(table);
    res.warnings.push(`${ctx.sourceLabel}: заголовок таблицы не найден — колонки определены автоматически, проверьте результат`);
  }

  let line = ctx.startLine;
  for (let r = headerIdx + 1; r < table.length; r++) {
    const cells = table[r].map((c) => (c ?? '').replace(/\s+/g, ' ').trim());
    const get = (f: Field) => (map![f] !== undefined ? cells[map![f]!] ?? '' : '');
    const nonEmpty = cells.filter(Boolean);
    const distinct = Array.from(new Set(nonEmpty));

    if (nonEmpty.length === 0) { res.skippedEmpty++; continue; }

    const name = get('name_ru');
    const qtyRaw = get('quantity');

    // Строка только с номером — пустая
    if (nonEmpty.every((v) => /^\d+\.?$/.test(v)) && !qtyRaw) { res.skippedEmpty++; continue; }

    // Строка-заголовок раздела («АБЗ LONGLI»): объединённая ячейка, один текст на несколько колонок
    if (distinct.length === 1 && nonEmpty.length >= 2 && !/^\d/.test(distinct[0])) {
      res.skippedSections.push(`${ctx.sourceLabel}: «${distinct[0]}»`);
      continue;
    }

    line++;
    const q = parseQuantity(qtyRaw);
    const unitCol = get('unit');
    const issues: string[] = [];
    const errors: string[] = [];
    if (!name) errors.push('Пустое наименование');
    if (q.review && q.reason) issues.push(q.reason);
    const key = `${ctx.sourceLabel}#${r}`;
    if (ctx.mergedCells && Array.from(ctx.mergedCells).some((k) => k.startsWith(`${r}:`)))
      issues.push('В строке есть объединённые ячейки — проверьте');
    if (ctx.imageCells && Array.from(ctx.imageCells).some((k) => k.startsWith(`${r}:`)))
      issues.push('В строке есть изображение — оно не импортируется, добавьте фото в карточку');

    res.rows.push({
      key,
      line,
      source: `${ctx.sourceLabel}, стр. ${r + 1}`,
      raw: table[r],
      name_ru: name,
      name_zh: get('name_zh'),
      sku: get('sku'),
      quantity: q.quantity,
      unit: unitCol ? unitCol : q.unit || 'шт',
      category: get('category'),
      location: get('location') || ctx.location,
      description: get('description'),
      comment: q.note,
      action: 'create',
      issues,
      errors,
    });
  }
  return res;
}

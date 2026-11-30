// Проверки перед загрузкой: повторы в файле, совпадения с каталогом, пустые поля, количество.
import type { ExistingProduct, ImportRow } from './types';

export function normName(s: string): string {
  return (s ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[хx×*]/g, 'x')              // 750х1060 / 750x1060 / 750*1060
    .replace(/[øфΦ]/g, 'ø')
    .replace(/мм|mm/g, '')
    .replace(/[\s.,;:()"'«»\-_/\\]+/g, '');
}

export function validateRows(input: ImportRow[], existing: ExistingProduct[], initial = false): ImportRow[] {
  const byName = new Map<string, ExistingProduct>();
  const byNorm = new Map<string, ExistingProduct>();
  const bySku = new Map<string, ExistingProduct>();
  for (const p of existing) {
    byName.set(p.name_ru.trim().toLowerCase(), p);
    byNorm.set(normName(p.name_ru), p);
    if (p.sku) bySku.set(p.sku.trim().toLowerCase(), p);
  }

  const seenName = new Map<string, ImportRow>();
  const seenNorm = new Map<string, ImportRow>();
  const seenSku = new Map<string, ImportRow>();

  return input.map((src) => {
    const r: ImportRow = { ...src, errors: [], issues: src.issues.filter((i) => !i.startsWith('⚑')) };
    if (r.action === 'skip') return r;

    const name = r.name_ru.trim();
    const sku = r.sku.trim().toLowerCase();

    if (!name && r.action === 'create') r.errors.push('Пустое наименование');
    const q = r.quantity.trim().replace(',', '.');
    if (q && (!/^\d+(\.\d{1,3})?$/.test(q) || Number(q) < 0)) r.errors.push(`Неверное количество «${r.quantity}»`);
    if (!q) r.issues.push('⚑ Количество не указано — товар будет создан с остатком 0');
    if (!r.unit.trim()) r.errors.push('Не указана единица измерения');

    // совпадение с каталогом
    const exact = (sku && bySku.get(sku)) || byName.get(name.toLowerCase());
    const similar = !exact ? byNorm.get(normName(name)) : undefined;
    if (r.action === 'merge') {
      if (!r.product_id) r.errors.push('Выберите товар для объединения');
    } else if (r.action === 'create') {
      if (exact) {
        if (initial) { r.action = 'skip'; r.product_id = exact.id; }
        else r.errors.push(`Уже есть в каталоге: «${exact.name_ru}» — выберите «Объединить» или «Пропустить»`);
        r.issues.push(`⚑ Совпадает с товаром каталога «${exact.name_ru}»`);
        if (!r.product_id) r.product_id = exact.id;
      } else if (similar) {
        r.issues.push(`⚑ Возможный дубликат товара каталога «${similar.name_ru}»`);
        if (!r.product_id) r.product_id = similar.id;
      }
    }

    // повторы внутри файла
    if (r.action === 'create' || r.action === 'sum') {
      const prevExact = seenName.get(name.toLowerCase());
      const prevNorm = seenNorm.get(normName(name));
      const prevSku = sku ? seenSku.get(sku) : undefined;
      if (r.action === 'sum') {
        if (!r.sum_with || !input.some((x) => x.key === r.sum_with && x.action === 'create'))
          r.errors.push('Строка, с которой нужно сложить, не выбрана или пропущена');
      } else if (prevSku) {
        r.errors.push(`Артикул повторяется (строка ${prevSku.line}) — выберите «Сложить» или «Пропустить»`);
        r.sum_with = prevSku.key;
      } else if (prevExact) {
        r.errors.push(`Повтор строки ${prevExact.line} — выберите «Сложить» или «Пропустить»`);
        r.sum_with = prevExact.key;
      } else if (prevNorm) {
        r.issues.push(`⚑ Похоже на строку ${prevNorm.line} «${prevNorm.name_ru}» — проверьте`);
      }
      if (r.action === 'create') {
        if (!prevExact) seenName.set(name.toLowerCase(), r);
        if (!prevNorm) seenNorm.set(normName(name), r);
        if (sku && !prevSku) seenSku.set(sku, r);
      }
    }
    return r;
  });
}

// Финальная подготовка: «Сложить» превращаем в сумму на первой строке.
export function buildCommitRows(rows: ImportRow[]) {
  const sums = new Map<string, number>();
  const notes = new Map<string, string[]>();
  for (const r of rows) {
    if (r.action === 'sum' && r.sum_with) {
      sums.set(r.sum_with, (sums.get(r.sum_with) ?? 0) + (Number(r.quantity.replace(',', '.')) || 0));
      notes.set(r.sum_with, [...(notes.get(r.sum_with) ?? []), `+ строка ${r.line}: ${r.quantity} ${r.unit}`]);
    }
  }
  return rows
    .filter((r) => r.action !== 'sum')
    .map((r) => {
      const base = Number(r.quantity.replace(',', '.')) || 0;
      const total = base + (sums.get(r.key) ?? 0);
      const comment = [r.comment, ...(notes.get(r.key) ?? [])].filter(Boolean).join('; ');
      return {
        line: r.line, action: r.action, product_id: r.action === 'merge' ? r.product_id : undefined,
        name_ru: r.name_ru.trim(), name_zh: r.name_zh.trim(), sku: r.sku.trim(),
        quantity: (r.quantity.trim() || sums.has(r.key)) ? String(Math.round(total * 1000) / 1000) : '',
        unit: r.unit.trim(), category: r.category.trim(), location: r.location.trim(),
        description: r.description.trim(), comment,
      };
    });
}

export function summarize(rows: ImportRow[]) {
  const s = { total: rows.length, create: 0, merge: 0, skip: 0, sum: 0, errors: 0, warnings: 0, qty: 0 };
  for (const r of rows) {
    s[r.action]++;
    if (r.errors.length) s.errors++;
    if (r.issues.length) s.warnings++;
    if (r.action !== 'skip') s.qty += Number(r.quantity.replace(',', '.')) || 0;
  }
  return s;
}

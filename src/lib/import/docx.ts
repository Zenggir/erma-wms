// Чтение таблиц из Word (.docx) без изменения исходного файла.
// Поддержка: несколько таблиц, заголовки над таблицами (→ место хранения),
// горизонтальное (gridSpan) и вертикальное (vMerge) объединение ячеек,
// переносы строк внутри ячеек, вложенные таблицы, изображения (предупреждение).
import JSZip from 'jszip';
import { rowsFromTable } from './table';
import type { ParsedFile } from './types';

interface XNode { name: string; attrs: Record<string, string>; children: XNode[]; text?: string }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (_, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? `&${e};`;
  });
}

// Минимальный XML-парсер (document.xml — корректный XML без DTD)
export function parseXml(xml: string): XNode {
  const root: XNode = { name: '#root', attrs: {}, children: [] };
  const stack: XNode[] = [root];
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const [, closing, name, attrStr, selfClose, text] = m;
    const top = stack[stack.length - 1];
    if (text !== undefined) {
      top.children.push({ name: '#text', attrs: {}, children: [], text: decode(text) });
    } else if (name) {
      if (closing) { stack.pop(); continue; }
      const attrs: Record<string, string> = {};
      (attrStr ?? '').replace(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g, (_s, k: string, _v, a?: string, b?: string) => {
        attrs[k] = decode(a ?? b ?? ''); return '';
      });
      const node: XNode = { name, attrs, children: [] };
      top.children.push(node);
      if (!selfClose) stack.push(node);
    }
  }
  return root;
}

const kids = (n: XNode, name: string) => n.children.filter((c) => c.name === name);
const first = (n: XNode, name: string) => n.children.find((c) => c.name === name);
function findDeep(n: XNode, name: string): XNode | undefined {
  for (const c of n.children) { if (c.name === name) return c; const d = findDeep(c, name); if (d) return d; }
  return undefined;
}

function textOf(n: XNode): string {
  let out = '';
  for (const c of n.children) {
    if (c.name === 'w:t') out += c.children.map((t) => t.text ?? '').join('');
    else if (c.name === 'w:tab') out += ' ';
    else if (c.name === 'w:br' || c.name === 'w:cr') out += '\n';
    else if (c.name === 'w:p') out += (out && !out.endsWith('\n') ? '\n' : '') + textOf(c);
    else if (c.name !== 'w:tbl' && c.name !== 'w:instrText' && c.name !== 'w:delText') out += textOf(c);
    else if (c.name === 'w:tbl') out += ' ' + textOf(c);   // вложенная таблица — просто текст
  }
  return out;
}

interface RawTable { cells: string[][]; merged: Set<string>; images: Set<string> }

function readTable(tbl: XNode): RawTable {
  const cells: string[][] = [];
  const merged = new Set<string>();
  const images = new Set<string>();
  kids(tbl, 'w:tr').forEach((tr, r) => {
    const row: string[] = [];
    for (const tc of kids(tr, 'w:tc')) {
      const pr = first(tc, 'w:tcPr');
      const span = parseInt(pr && first(pr, 'w:gridSpan')?.attrs['w:val'] || '1', 10) || 1;
      const vMerge = pr ? first(pr, 'w:vMerge') : undefined;
      const col = row.length;
      let text = textOf(tc).trim();
      if (findDeep(tc, 'w:drawing') || findDeep(tc, 'w:pict')) images.add(`${r}:${col}`);
      if (vMerge && vMerge.attrs['w:val'] !== 'restart') {
        // продолжение вертикального объединения — текст не копируем (чтобы не задвоить количество)
        text = '';
        merged.add(`${r}:${col}`);
      }
      for (let i = 0; i < span; i++) row.push(text);   // как в Word: объединённый текст виден во всех колонках
      if (span > 1 && text) merged.add(`${r}:${col}`);
    }
    cells.push(row);
  });
  return { cells, merged, images };
}

export async function parseDocx(data: ArrayBuffer | Uint8Array): Promise<ParsedFile> {
  const zip = await JSZip.loadAsync(data);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) throw new Error('Файл не похож на документ Word (.docx)');
  const body = findDeep(parseXml(docXml), 'w:body');
  if (!body) throw new Error('В документе не найдено содержимое');

  const result: ParsedFile = { rows: [], warnings: [], skippedEmpty: 0, skippedSections: [] };
  let heading = '';
  let tableNo = 0;
  for (const el of body.children) {
    if (el.name === 'w:p') {
      const t = textOf(el).replace(/\s+/g, ' ').trim();
      if (t) heading = t;
    } else if (el.name === 'w:tbl') {
      tableNo++;
      const raw = readTable(el);
      const label = heading ? `${heading}, табл. ${tableNo}` : `Таблица ${tableNo}`;
      const part = rowsFromTable(raw.cells, {
        sourceLabel: label, location: heading, startLine: result.rows.length,
        mergedCells: raw.merged, imageCells: raw.images,
      });
      result.rows.push(...part.rows);
      result.warnings.push(...part.warnings);
      result.skippedEmpty += part.skippedEmpty;
      result.skippedSections.push(...part.skippedSections);
    }
  }
  if (tableNo === 0) result.warnings.push('В документе нет таблиц. Сохраните список в виде таблицы Word или Excel.');
  return result;
}

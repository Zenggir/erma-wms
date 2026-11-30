export type ImportAction = 'create' | 'merge' | 'skip' | 'sum';

export interface ImportRow {
  key: string;            // уникальный ключ строки в предпросмотре
  line: number;           // порядковый номер строки в предпросмотре
  source: string;         // откуда строка: «Склад Канат, табл. 1, стр. 5»
  raw: string[];          // исходные ячейки (для ручной проверки)
  name_ru: string;
  name_zh: string;
  sku: string;
  quantity: string;       // строкой — пользователь может править
  unit: string;
  category: string;
  location: string;
  description: string;
  comment: string;        // исходная запись количества, если она была неоднозначной
  action: ImportAction;
  product_id?: string;    // для «Объединить» с существующим товаром
  sum_with?: string;      // для «Сложить» с другой строкой файла (key)
  issues: string[];       // предупреждения: требуют внимания, но не блокируют
  errors: string[];       // ошибки: блокируют загрузку
}

export interface ParsedFile {
  rows: ImportRow[];
  warnings: string[];     // общие предупреждения по файлу
  skippedEmpty: number;
  skippedSections: string[];
}

export interface ExistingProduct {
  id: string;
  name_ru: string;
  sku: string | null;
}

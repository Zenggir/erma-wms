// Разбор записи количества из Word/Excel: «150 шт», «1 рулон (100 м)», «8 шт(4+4)», «24м (6 мешок)».
// Правило: берём первое число и единицу; всё остальное сохраняем в комментарий
// и помечаем строку для ручной проверки.

const UNIT_ALIASES: Record<string, string> = {
  'шт': 'шт', 'штук': 'шт', 'штуки': 'шт', 'штука': 'шт', 'pcs': 'шт', 'pc': 'шт',
  'комп': 'комп', 'компл': 'комп', 'комплект': 'комп', 'комплекта': 'комп', 'комплектов': 'комп', 'к-т': 'комп', 'кт': 'комп', 'set': 'комп',
  'м': 'м', 'метр': 'м', 'метра': 'м', 'метров': 'м', 'm': 'м', 'пм': 'м', 'п.м': 'м',
  'рулон': 'рулон', 'рулона': 'рулон', 'рулонов': 'рулон',
  'ящик': 'ящик', 'ящика': 'ящик', 'ящиков': 'ящик',
  'коробок': 'коробка', 'коробка': 'коробка', 'коробки': 'коробка', 'кор': 'коробка',
  'мешок': 'мешок', 'мешка': 'мешок', 'мешков': 'мешок',
  'кг': 'кг', 'kg': 'кг', 'л': 'л', 'литр': 'л', 'литров': 'л',
  'пара': 'пара', 'пары': 'пара', 'пар': 'пара',
  'упак': 'упак', 'уп': 'упак', 'упаковка': 'упак',
};

export function normalizeUnit(u: string): string {
  const key = u.toLowerCase().replace(/\.+$/, '').trim();
  return UNIT_ALIASES[key] ?? key;
}

export interface ParsedQuantity {
  quantity: string;      // '' если не удалось определить
  unit: string;
  note: string;          // исходная запись, если в ней было что-то кроме «число единица»
  review: boolean;       // нужна ручная проверка
  reason?: string;
}

export function parseQuantity(rawInput: string): ParsedQuantity {
  const raw = (rawInput ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return { quantity: '', unit: '', note: '', review: true, reason: 'Нет количества' };

  const m = raw.match(/^(\d+(?:[.,]\d+)?)\s*([A-Za-zА-Яа-яЁё\-.]*)\s*(.*)$/);
  if (!m) return { quantity: '', unit: '', note: raw, review: true, reason: `Не удалось распознать количество «${raw}»` };

  const quantity = m[1].replace(',', '.');
  const unitRaw = m[2] ?? '';
  const rest = (m[3] ?? '').trim();
  const unit = unitRaw ? normalizeUnit(unitRaw) : '';

  if (!rest) return { quantity, unit, note: '', review: false };
  return {
    quantity, unit, note: raw, review: true,
    reason: `Уточнение в количестве: «${raw}» — взято ${quantity} ${unit || ''}`.trim(),
  };
}

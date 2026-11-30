import type { OperationType, OperationStatus, Role } from './types';

export const TZ = 'Asia/Almaty';

const dtf = new Intl.DateTimeFormat('ru-RU', {
  timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const df = new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });

export const fmtDateTime = (iso?: string | null) => (iso ? dtf.format(new Date(iso)) : '—');
export const fmtDate = (iso?: string | null) => (iso ? df.format(new Date(iso)) : '—');
export const fmtQty = (n?: number | string | null) =>
  n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 3 });
export const fmtMoney = (n?: number | null) =>
  n === null || n === undefined ? '—' : Number(n).toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' ₸';

export const OP_LABEL: Record<OperationType, string> = {
  receipt: 'Приход', issue: 'Выдача', return: 'Возврат', adjustment: 'Корректировка',
  transfer: 'Перемещение', reversal: 'Сторно', opening: 'Начальный остаток',
};
export const OP_COLOR: Record<OperationType, string> = {
  receipt: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  issue: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  return: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  adjustment: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  transfer: 'bg-cyan-50 text-cyan-700 ring-cyan-600/20',
  reversal: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  opening: 'bg-slate-100 text-slate-700 ring-slate-500/20',
};
export const STATUS_LABEL: Record<OperationStatus, string> = {
  pending: 'Ожидает подтверждения', posted: 'Проведена', rejected: 'Отклонена',
};
export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Администратор', manager: 'Руководитель', storekeeper: 'Складчик',
};

// ---------- периоды в часовом поясе Asia/Almaty ----------
function tzOffsetMs(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - date.getTime();
}

/** Начало суток (Алматы) для даты YYYY-MM-DD → ISO UTC */
export function zonedDayStart(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  return new Date(guess - tzOffsetMs(new Date(guess))).toISOString();
}

/** Сегодняшняя дата в Алматы YYYY-MM-DD */
export function todayYmd(shiftDays = 0): string {
  const now = new Date(Date.now() + shiftDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);
}

export type PeriodKey = 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'custom';
export const PERIOD_LABEL: Record<PeriodKey, string> = {
  all: 'Всё время', today: 'Сегодня', yesterday: 'Вчера', week: 'Эта неделя', month: 'Этот месяц', custom: 'Период',
};

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function periodRange(key: PeriodKey, from?: string, to?: string): { from?: string; to?: string } {
  const today = todayYmd();
  switch (key) {
    case 'today': return { from: zonedDayStart(today), to: zonedDayStart(addDays(today, 1)) };
    case 'yesterday': return { from: zonedDayStart(addDays(today, -1)), to: zonedDayStart(today) };
    case 'week': {
      const [y, m, d] = today.split('-').map(Number);
      const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // пн = 0
      return { from: zonedDayStart(addDays(today, -dow)), to: zonedDayStart(addDays(today, 1)) };
    }
    case 'month': return { from: zonedDayStart(today.slice(0, 8) + '01'), to: zonedDayStart(addDays(today, 1)) };
    case 'custom': return {
      from: from ? zonedDayStart(from) : undefined,
      to: to ? zonedDayStart(addDays(to, 1)) : undefined,
    };
    default: return {};
  }
}

export function newRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Безопасная строка для фильтра .or() PostgREST */
export function safeSearch(q: string): string {
  return q.replace(/[,()%*\\]/g, ' ').trim();
}

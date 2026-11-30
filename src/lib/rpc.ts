'use client';
import { createClient } from './supabase/client';

export interface OpResult { id: string; number: string; duplicate: boolean }

/** Ошибка связи: операция могла провестись или нет — повтор с тем же ID безопасен */
export class UncertainNetworkError extends Error {
  constructor() {
    super('Связь прервалась. Нажмите «Повторить» — операция не задвоится: система узнает её по идентификатору.');
  }
}

type PgError = { message?: string; code?: string; details?: string; hint?: string } | null;

export function isNetworkError(e: PgError | unknown): boolean {
  const msg = String((e as PgError)?.message ?? e ?? '');
  return /Failed to fetch|NetworkError|Load failed|network|ECONNRESET|timeout|fetch failed/i.test(msg);
}

export function humanError(e: PgError | unknown): string {
  const err = e as PgError;
  const msg = err?.message ?? String(e ?? 'Неизвестная ошибка');
  if (err?.code === '42501' || /permission denied|row-level security/i.test(msg)) {
    return /[а-я]/i.test(msg) ? msg : 'Недостаточно прав для этого действия';
  }
  if (/duplicate key value.*companies_bin/i.test(msg)) return 'Компания с таким БИН уже есть';
  if (/duplicate key value.*(companies_name|suppliers_name)/i.test(msg)) return 'Запись с таким названием уже есть';
  if (/duplicate key value.*products_sku/i.test(msg)) return 'Товар с таким артикулом уже есть';
  if (/bin_format/i.test(msg)) return 'БИН должен состоять из 12 цифр';
  if (/JWT expired|Invalid Refresh Token/i.test(msg)) return 'Сессия истекла — войдите заново';
  return msg;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Проведение складской операции. Повторяет запрос при сбое сети с ТЕМ ЖЕ client_request_id —
 * сервер вернёт уже проведённую операцию вместо дубля.
 */
export async function submitOperation(fn: string, payload: Record<string, unknown>): Promise<OpResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Нет подключения к интернету. Операция не отправлена.');
  }
  const supabase = createClient();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { data, error } = await supabase.rpc(fn, { p: payload });
      if (!error) return data as OpResult;
      if (!isNetworkError(error)) throw new Error(humanError(error));
    } catch (e) {
      if (!isNetworkError(e)) throw e instanceof Error ? e : new Error(humanError(e));
    }
    if (attempt < 2) await sleep(1500 * (attempt + 1));
  }
  throw new UncertainNetworkError();
}

/** Вызов RPC с понятной ошибкой */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await createClient().rpc(fn, args);
  if (error) throw new Error(humanError(error));
  return data as T;
}

'use client';
import { humanError } from './rpc';

/**
 * Загрузка всех строк порциями по 1000 (лимит Supabase API на один запрос).
 * build() должен каждый раз создавать новый запрос с сортировкой — для стабильных страниц.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchAll<T>(build: () => any, max = 100000): Promise<T[]> {
  const PAGE = 1000;
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw new Error(humanError(error));
    const chunk = (data ?? []) as T[];
    out.push(...chunk);
    if (chunk.length < PAGE) break;
  }
  return out;
}

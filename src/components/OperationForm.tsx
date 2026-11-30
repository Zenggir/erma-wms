'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Trash2, CheckCircle2, AlertTriangle, RotateCcw } from 'lucide-react';
import { fmtQty } from '@/lib/format';
import type { StockRow } from '@/lib/types';
import { Alert, Button, Card, Input } from './ui';
import ProductPicker from './ProductPicker';

export interface Line { product: StockRow; quantity: string; price: string }

/** Строки операции: добавление товаров, количество, (цена) */
export function LinesEditor({ lines, onChange, mode }: { lines: Line[]; onChange: (l: Line[]) => void; mode: 'receipt' | 'issue' }) {
  const add = (p: StockRow) => {
    const existing = lines.findIndex((l) => l.product.id === p.id);
    if (existing >= 0) {
      const next = [...lines];
      next[existing] = { ...next[existing], quantity: String((Number(next[existing].quantity) || 0) + 1) };
      onChange(next);
    } else onChange([...lines, { product: p, quantity: mode === 'issue' && p.qty_available < 1 ? String(p.qty_available) : '1', price: '' }]);
  };
  const set = (i: number, patch: Partial<Line>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <Card title={`Товары (${lines.length})`}>
      <ProductPicker onPick={add} autoFocus={lines.length === 0} />
      {lines.length === 0 && <p className="mt-3 text-sm text-slate-500">Найдите товар по названию или артикулу, либо отсканируйте QR-код. Можно добавить несколько товаров.</p>}
      <ul className="mt-3 divide-y divide-slate-100">
        {lines.map((l, i) => {
          const q = Number(l.quantity.replace(',', '.'));
          const over = mode === 'issue' && q > Number(l.product.qty_available);
          const after = mode === 'issue' ? Number(l.product.qty_available) - (q || 0) : Number(l.product.qty_available) + (q || 0);
          return (
            <li key={l.product.id} className="py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{l.product.name_ru}</p>
                  <p className="text-xs text-slate-500">
                    {l.product.sku ? `арт. ${l.product.sku} · ` : ''}на складе: <b>{fmtQty(l.product.qty_available)} {l.product.unit_code}</b>
                    {q > 0 && !over && <> → станет <b>{fmtQty(after)}</b></>}
                  </p>
                </div>
                <button type="button" onClick={() => onChange(lines.filter((_, j) => j !== i))} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Удалить строку">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <div className="flex items-center">
                  <button type="button" className="h-10 w-10 rounded-l-lg bg-slate-100 text-lg" onClick={() => set(i, { quantity: String(Math.max(0, (q || 0) - 1)) })}>−</button>
                  <Input value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} inputMode="decimal"
                    className={`h-10 w-24 rounded-none text-center text-base font-semibold ${over ? 'ring-rose-500' : ''}`} />
                  <button type="button" className="h-10 w-10 rounded-r-lg bg-slate-100 text-lg" onClick={() => set(i, { quantity: String((q || 0) + 1) })}>+</button>
                </div>
                <span className="text-sm text-slate-500">{l.product.unit_code}</span>
                {mode === 'issue' && (
                  <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => set(i, { quantity: String(l.product.qty_available) })}>всё ({fmtQty(l.product.qty_available)})</button>
                )}
                {mode === 'receipt' && (
                  <Input value={l.price} onChange={(e) => set(i, { price: e.target.value })} inputMode="decimal" placeholder="Цена, ₸ (необяз.)" className="h-10 w-40" />
                )}
              </div>
              {over && <p className="mt-1 flex items-center gap-1 text-xs text-rose-600"><AlertTriangle className="h-3.5 w-3.5" />Нельзя выдать больше, чем есть на складе ({fmtQty(l.product.qty_available)})</p>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function validateLines(lines: Line[], mode: 'receipt' | 'issue'): string | null {
  if (!lines.length) return 'Добавьте хотя бы один товар';
  for (const l of lines) {
    const q = Number(l.quantity.replace(',', '.'));
    if (!q || q <= 0 || Number.isNaN(q)) return `«${l.product.name_ru}»: укажите количество больше нуля`;
    if (mode === 'issue' && q > Number(l.product.qty_available)) return `«${l.product.name_ru}»: на складе только ${fmtQty(l.product.qty_available)} ${l.product.unit_code}`;
    if (l.price && Number.isNaN(Number(l.price.replace(',', '.')))) return `«${l.product.name_ru}»: неверная цена`;
  }
  return null;
}

/** Экран результата: успех, ошибка или «связь прервалась — повторить» */
export function SubmitResult({ result, uncertain, error, onRetry, onNew, extra, retrying }: {
  result: { id: string; number: string; duplicate: boolean } | null; uncertain: boolean; error: string | null;
  onRetry: () => void; onNew: () => void; extra?: ReactNode; retrying?: boolean;
}) {
  if (result) {
    return (
      <Card>
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <CheckCircle2 className="h-14 w-14 text-emerald-500" />
          <h2 className="text-lg font-semibold">Операция {result.number} проведена</h2>
          {result.duplicate && <p className="text-sm text-slate-500">Повторная отправка — операция уже была проведена ранее, дубль не создан.</p>}
          {extra}
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Link href={`/operations/${result.id}`} className="rounded-lg px-4 py-2 text-sm font-medium text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50">Открыть операцию</Link>
            <Button onClick={onNew}>Новая операция</Button>
          </div>
        </div>
      </Card>
    );
  }
  if (uncertain) {
    return (
      <Alert kind="warning">
        <p className="font-medium">Связь прервалась — неизвестно, дошла ли операция до сервера.</p>
        <p className="mt-1">Нажмите «Повторить»: если операция уже проведена, система покажет её номер и не создаст дубль.</p>
        <Button className="mt-3" onClick={onRetry} loading={retrying}><RotateCcw className="h-4 w-4" />Повторить</Button>
      </Alert>
    );
  }
  if (error) return <Alert>{error}</Alert>;
  return null;
}

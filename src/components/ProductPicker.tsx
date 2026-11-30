'use client';
import { useEffect, useRef, useState } from 'react';
import { Search, QrCode } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtQty, safeSearch } from '@/lib/format';
import { useDebounced } from '@/lib/hooks';
import type { StockRow } from '@/lib/types';
import { Input, cx } from './ui';
import QrScanner from './QrScanner';

/** Поиск товара по названию (рус/кит), артикулу. Enter — выбрать первый. */
export default function ProductPicker({ onPick, placeholder = 'Поиск товара: название, артикул, 中文…', autoFocus, excludeIds = [] }:
  { onPick: (p: StockRow) => void; placeholder?: string; autoFocus?: boolean; excludeIds?: string[] }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<StockRow[]>([]);
  const [open, setOpen] = useState(false);
  const [scan, setScan] = useState(false);
  const [active, setActive] = useState(0);
  const dq = useDebounced(q, 250);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const s = safeSearch(dq);
    if (!s) { setList([]); return; }
    let cancel = false;
    createClient().from('v_stock').select('*').eq('is_archived', false)
      .or(`name_ru.ilike.%${s}%,sku.ilike.%${s}%,name_zh.ilike.%${s}%,name_extra.ilike.%${s}%`)
      .order('name_ru').limit(20)
      .then(({ data }) => { if (!cancel) { setList((data as StockRow[]) ?? []); setActive(0); } });
    return () => { cancel = true; };
  }, [dq]);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const visible = list.filter((p) => !excludeIds.includes(p.id));
  const pick = (p: StockRow) => { onPick(p); setQ(''); setList([]); setOpen(false); };

  const onScanned = async (text: string) => {
    setScan(false);
    const token = text.match(/\/q\/([0-9a-f-]{36})/i)?.[1];
    const supabase = createClient();
    const { data } = token
      ? await supabase.from('v_stock').select('*').eq('qr_token', token).maybeSingle()
      : await supabase.from('v_stock').select('*').ilike('sku', text.trim()).maybeSingle();
    if (data) pick(data as StockRow); else { setQ(text); setOpen(true); }
  };

  return (
    <div ref={boxRef} className="relative">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={q} autoFocus={autoFocus} placeholder={placeholder} className="pl-9"
            onChange={(e) => { setQ(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, visible.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              if (e.key === 'Enter') { e.preventDefault(); if (visible[active]) pick(visible[active]); }
            }}
          />
        </div>
        <button type="button" onClick={() => setScan(true)} className="rounded-lg px-3 ring-1 ring-slate-300 hover:bg-slate-50" title="Сканировать QR">
          <QrCode className="h-5 w-5 text-slate-600" />
        </button>
      </div>
      {open && q && (
        <ul className="absolute z-40 mt-1 max-h-80 w-full overflow-y-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-slate-200">
          {visible.length === 0 && <li className="px-3 py-3 text-sm text-slate-500">Ничего не найдено</li>}
          {visible.map((p, i) => (
            <li key={p.id}>
              <button type="button" onClick={() => pick(p)}
                className={cx('flex w-full items-start justify-between gap-3 px-3 py-2 text-left text-sm', i === active ? 'bg-brand-50' : 'hover:bg-slate-50')}>
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-900">{p.name_ru}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {[p.sku && `арт. ${p.sku}`, p.name_zh, p.location_name].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className={cx('shrink-0 text-xs font-semibold', p.qty_available > 0 ? 'text-slate-700' : 'text-rose-600')}>
                  {fmtQty(p.qty_available)} {p.unit_code}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {scan && <QrScanner onResult={onScanned} onClose={() => setScan(false)} />}
    </div>
  );
}

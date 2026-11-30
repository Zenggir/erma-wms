'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Package, Boxes, PackagePlus, PackageMinus, AlertTriangle, XCircle, SlidersHorizontal } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime, fmtQty, ROLE_LABEL } from '@/lib/format';
import { useCan, useProfile } from '@/lib/hooks';
import type { OperationRow, Role, StockRow } from '@/lib/types';
import { Card, LinkButton, OpBadge, Spinner, StatCard, StockBadge, Empty } from '@/components/ui';

interface Summary {
  products_count: number; units_total: number; low_stock: number; out_of_stock: number;
  receipts_month: number; issues_month: number; pending_adjustments: number;
  chart: { day: string; receipts: number; issues: number }[];
  staff: { full_name: string; role: Role; receipts: number; issues: number; returns: number; total: number; last_at: string | null }[];
}

export default function Dashboard() {
  const profile = useProfile();
  const can = useCan();
  const [s, setS] = useState<Summary | null>(null);
  const [recent, setRecent] = useState<OperationRow[]>([]);
  const [low, setLow] = useState<StockRow[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    supabase.rpc('dashboard_summary').then(({ data, error }) => (error ? setErr(error.message) : setS(data as Summary)));
    supabase.from('v_operations').select('*').order('occurred_at', { ascending: false }).limit(10)
      .then(({ data }) => setRecent((data as OperationRow[]) ?? []));
    supabase.from('v_stock').select('*').eq('is_archived', false).in('stock_status', ['low', 'out'])
      .order('qty_available').limit(12).then(({ data }) => setLow((data as StockRow[]) ?? []));
  }, []);

  if (err) return <Card><p className="text-sm text-rose-600">{err}</p></Card>;
  if (!s) return <Spinner />;
  const max = Math.max(1, ...s.chart.map((c) => Math.max(c.receipts, c.issues)));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold md:text-2xl">Здравствуйте, {profile.full_name.split(' ')[0]}</h1>
          <p className="text-sm text-slate-500">{ROLE_LABEL[profile.role]} · данные обновляются при каждой операции</p>
        </div>
        {can.operate && (
          <div className="hidden gap-2 sm:flex">
            <LinkButton href="/receipts/new" variant="success"><PackagePlus className="h-4 w-4" />Приход</LinkButton>
            <LinkButton href="/issues/new"><PackageMinus className="h-4 w-4" />Выдача</LinkButton>
          </div>
        )}
      </div>

      {s.pending_adjustments > 0 && can.approve && (
        <Link href="/adjustments" className="flex items-center gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          <SlidersHorizontal className="h-5 w-5" />Ожидают подтверждения корректировок: <b>{s.pending_adjustments}</b>
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Наименований" value={fmtQty(s.products_count)} icon={<Package className="h-5 w-5" />} href="/products" />
        <StatCard label="Единиц на складе" value={fmtQty(s.units_total)} icon={<Boxes className="h-5 w-5" />} tone="slate" href="/products" />
        <StatCard label="Поступлений за месяц" value={s.receipts_month} icon={<PackagePlus className="h-5 w-5" />} tone="green" href="/receipts" />
        <StatCard label="Выдач за месяц" value={s.issues_month} icon={<PackageMinus className="h-5 w-5" />} href="/issues" />
        <StatCard label="Низкий остаток" value={s.low_stock} icon={<AlertTriangle className="h-5 w-5" />} tone="amber" href="/products?stock=low" />
        <StatCard label="Нет в наличии" value={s.out_of_stock} icon={<XCircle className="h-5 w-5" />} tone="rose" href="/products?stock=out" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Поступления и выдачи за 30 дней" className="lg:col-span-2">
          <div className="flex h-48 items-end gap-[3px]">
            {s.chart.map((c) => (
              <div key={c.day} className="group relative flex h-full flex-1 items-end gap-[1px]" title={`${c.day}: приход ${c.receipts}, выдача ${c.issues}`}>
                <div className="flex-1 rounded-t bg-emerald-500" style={{ height: `${(c.receipts / max) * 100}%`, minHeight: c.receipts ? 3 : 0 }} />
                <div className="flex-1 rounded-t bg-brand-600" style={{ height: `${(c.issues / max) * 100}%`, minHeight: c.issues ? 3 : 0 }} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-slate-400">
            <span>{s.chart[0]?.day.split('-').reverse().slice(0, 2).join('.')}</span>
            <span className="flex gap-3">
              <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm bg-emerald-500" />Приход</span>
              <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm bg-brand-600" />Выдача</span>
            </span>
            <span>сегодня</span>
          </div>
        </Card>

        <Card title="Активность сотрудников (месяц)" padded={false}>
          <ul className="divide-y divide-slate-100">
            {s.staff.map((u) => (
              <li key={u.full_name} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{u.full_name}</p>
                  <p className="text-xs text-slate-500">{ROLE_LABEL[u.role]} · последняя: {u.last_at ? fmtDateTime(u.last_at) : '—'}</p>
                </div>
                <div className="text-right text-xs text-slate-600">
                  <p className="text-base font-semibold text-slate-900">{u.total}</p>
                  <p>пр {u.receipts} · вд {u.issues} · вз {u.returns}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Последние операции" actions={<Link href="/operations" className="text-xs text-brand-600 hover:underline">Вся история →</Link>} padded={false}>
          {recent.length === 0 ? <Empty title="Операций пока нет" /> : (
            <ul className="divide-y divide-slate-100">
              {recent.map((o) => (
                <li key={o.id}>
                  <Link href={`/operations/${o.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-slate-50">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2"><OpBadge type={o.type} /><span className="font-medium">{o.number}</span></div>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {o.company_name ?? o.supplier_name ?? o.reason ?? o.comment ?? ''} · {o.created_by_name}
                      </p>
                    </div>
                    <div className="shrink-0 text-right text-xs text-slate-500">
                      <p>{fmtDateTime(o.occurred_at)}</p><p>{o.items_count} поз.</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Заканчиваются / нет в наличии" actions={<Link href="/products?stock=low" className="text-xs text-brand-600 hover:underline">Все →</Link>} padded={false}>
          {low.length === 0 ? <Empty title="Все товары в достаточном количестве" /> : (
            <ul className="divide-y divide-slate-100">
              {low.map((p) => (
                <li key={p.id}>
                  <Link href={`/products/${p.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-slate-50">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{p.name_ru}</p>
                      <p className="text-xs text-slate-500">{p.sku ? `арт. ${p.sku} · ` : ''}мин. {fmtQty(p.min_qty)} {p.unit_code}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-semibold">{fmtQty(p.qty_available)} {p.unit_code}</span>
                      <StockBadge status={p.stock_status} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus, Upload, Search, QrCode } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtQty, safeSearch } from '@/lib/format';
import { useCan, useDebounced } from '@/lib/hooks';
import type { RefItem, StockRow } from '@/lib/types';
import type { Column } from '@/lib/export';
import { Card, DataTable, Input, LinkButton, PageHeader, Pager, Select, Spinner, StockBadge } from '@/components/ui';
import { ExportButtons } from '@/components/Filters';
import { fetchAll } from '@/lib/fetchAll';

const PAGE = 50;

const exportCols: Column<StockRow>[] = [
  { header: 'Артикул', value: (r) => r.sku, width: 14 },
  { header: 'Наименование', value: (r) => r.name_ru, width: 45 },
  { header: 'Китайское название', value: (r) => r.name_zh, width: 20 },
  { header: 'Категория', value: (r) => r.category_name, width: 20 },
  { header: 'Оборудование', value: (r) => r.equipment_name, width: 14 },
  { header: 'Место', value: (r) => [r.location_name, r.location_note].filter(Boolean).join(', '), width: 18 },
  { header: 'Остаток', value: (r) => Number(r.qty_available), width: 10 },
  { header: 'Брак', value: (r) => Number(r.qty_damaged) || null, width: 8 },
  { header: 'Ед.', value: (r) => r.unit_code, width: 7 },
  { header: 'Мин.', value: (r) => Number(r.min_qty) || null, width: 8 },
];

function ProductsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const can = useCan();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [category, setCategory] = useState(params.get('category') ?? '');
  const [equipment, setEquipment] = useState(params.get('equipment') ?? '');
  const [stock, setStock] = useState(params.get('stock') ?? '');
  const [location, setLocation] = useState('');
  const [sort, setSort] = useState('name');
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<StockRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [cats, setCats] = useState<RefItem[]>([]);
  const [eqs, setEqs] = useState<{ code: string; name: string }[]>([]);
  const [locs, setLocs] = useState<RefItem[]>([]);
  const dq = useDebounced(q, 300);

  useEffect(() => {
    const s = createClient();
    s.from('categories').select('id,name,is_active').eq('is_active', true).order('name').then(({ data }) => setCats((data as RefItem[]) ?? []));
    s.from('equipment_types').select('code,name').eq('is_active', true).order('sort_order').then(({ data }) => setEqs(data ?? []));
    s.from('storage_locations').select('id,name,is_active').eq('is_active', true).order('name').then(({ data }) => setLocs((data as RefItem[]) ?? []));
  }, []);

  const buildQuery = () => {
    let query = createClient().from('v_stock').select('*', { count: 'exact' }).eq('is_archived', archived);
    const s = safeSearch(dq);
    if (s) query = query.or(`name_ru.ilike.%${s}%,sku.ilike.%${s}%,name_zh.ilike.%${s}%,name_extra.ilike.%${s}%`);
    if (category) query = query.eq('category_id', category);
    if (equipment) query = query.eq('equipment_type', equipment);
    if (location) query = query.eq('location_id', location);
    if (stock === 'in') query = query.gt('qty_available', 0);
    if (stock === 'low' || stock === 'out') query = query.eq('stock_status', stock);
    if (stock === 'damaged') query = query.gt('qty_damaged', 0);
    if (sort === 'name') query = query.order('name_ru');
    if (sort === 'qty_asc') query = query.order('qty_available').order('name_ru');
    if (sort === 'qty_desc') query = query.order('qty_available', { ascending: false }).order('name_ru');
    if (sort === 'new') query = query.order('created_at', { ascending: false });
    return query;
  };

  useEffect(() => { setPage(0); }, [dq, category, equipment, stock, location, sort, archived]);
  useEffect(() => {
    let cancel = false;
    setRows(null);
    buildQuery().range(page * PAGE, page * PAGE + PAGE - 1).then(({ data, count }) => {
      if (cancel) return;
      setRows((data as StockRow[]) ?? []);
      setTotal(count ?? 0);
    });
    return () => { cancel = true; };
  }, [dq, category, equipment, stock, location, sort, archived, page]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <PageHeader title="Все товары" subtitle="Каталог запчастей и текущие остатки"
        actions={<>
          {can.admin && <LinkButton href="/products/import" variant="secondary"><Upload className="h-4 w-4" />Импорт</LinkButton>}
          <LinkButton href="/products/labels" variant="secondary"><QrCode className="h-4 w-4" />QR-наклейки</LinkButton>
          {can.admin && <LinkButton href="/products/new"><Plus className="h-4 w-4" />Добавить товар</LinkButton>}
        </>} />

      <Card padded={false}>
        <div className="grid gap-2 border-b border-slate-100 p-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Название, артикул, 中文…" className="pl-9" />
          </div>
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Все категории</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select value={equipment} onChange={(e) => setEquipment(e.target.value)}>
            <option value="">Всё оборудование</option>{eqs.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </Select>
          <Select value={stock} onChange={(e) => setStock(e.target.value)}>
            <option value="">Любое наличие</option><option value="in">В наличии</option>
            <option value="low">Мало</option><option value="out">Нет в наличии</option><option value="damaged">Есть брак</option>
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="name">По названию</option><option value="qty_asc">Остаток ↑</option>
            <option value="qty_desc">Остаток ↓</option><option value="new">Сначала новые</option>
          </Select>
          <Select value={location} onChange={(e) => setLocation(e.target.value)}>
            <option value="">Все места хранения</option>{locs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} className="rounded" />Архив
          </label>
          <div className="flex items-center sm:col-span-2 lg:col-span-4 lg:justify-end">
            <ExportButtons filename="Остатки" title="Складские остатки" columns={exportCols}
              getRows={() => fetchAll<StockRow>(() => buildQuery().order('id'))} />
          </div>
        </div>

        {rows === null ? <Spinner /> : (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            onRowClick={(r) => router.push(`/products/${r.id}`)}
            empty="Товары не найдены"
            mobile={(r) => (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{r.name_ru}</p>
                  <p className="truncate text-xs text-slate-500">{[r.sku && `арт. ${r.sku}`, r.name_zh, r.location_name].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold">{fmtQty(r.qty_available)} <span className="text-xs font-normal text-slate-500">{r.unit_code}</span></p>
                  {r.stock_status !== 'ok' && <StockBadge status={r.stock_status} />}
                </div>
              </div>
            )}
            columns={[
              { header: 'Артикул', cell: (r) => <span className="font-mono text-xs">{r.sku ?? '—'}</span> },
              { header: 'Наименование', cell: (r) => <div><p className="font-medium text-slate-900">{r.name_ru}</p>{r.name_zh && <p className="text-xs text-slate-500">{r.name_zh}</p>}</div> },
              { header: 'Категория', cell: (r) => <span className="text-slate-600">{r.category_name ?? '—'}</span> },
              { header: 'Оборуд.', cell: (r) => r.equipment_name ?? '—' },
              { header: 'Место', cell: (r) => <span className="text-slate-600">{[r.location_name, r.location_note].filter(Boolean).join(', ') || '—'}</span> },
              { header: 'Остаток', className: 'text-right', cell: (r) => <span className="font-semibold">{fmtQty(r.qty_available)} <span className="font-normal text-slate-500">{r.unit_code}</span>{Number(r.qty_damaged) > 0 && <span className="block text-xs text-rose-600">брак {fmtQty(r.qty_damaged)}</span>}</span> },
              { header: 'Статус', cell: (r) => <StockBadge status={r.stock_status} /> },
            ]}
          />
        )}
        <Pager page={page} pageSize={PAGE} total={total} onPage={setPage} />
      </Card>
    </div>
  );
}

export default function ProductsPage() {
  return <Suspense fallback={<Spinner />}><ProductsInner /></Suspense>;
}

'use client';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime, fmtQty, OP_LABEL, periodRange, safeSearch, STATUS_LABEL } from '@/lib/format';
import { useDebounced } from '@/lib/hooks';
import { fetchAll } from '@/lib/fetchAll';
import type { Column } from '@/lib/export';
import type { Company, OperationItemRow, OperationRow, OperationType, Profile, StockRow } from '@/lib/types';
import { Card, DataTable, Input, OpBadge, Pager, Select, Spinner, StatusBadge } from './ui';
import { ExportButtons, PeriodFilter, type PeriodValue } from './Filters';
import ProductPicker from './ProductPicker';

const PAGE = 50;

const itemCols: Column<OperationItemRow>[] = [
  { header: 'Дата', value: (r) => fmtDateTime(r.occurred_at), width: 17 },
  { header: '№', value: (r) => r.number, width: 16 },
  { header: 'Тип', value: (r) => OP_LABEL[r.type], width: 13 },
  { header: 'Товар', value: (r) => r.name_ru, width: 40 },
  { header: 'Артикул', value: (r) => r.sku, width: 12 },
  { header: 'Кол-во', value: (r) => Number(r.quantity), width: 9 },
  { header: 'Ед.', value: (r) => r.unit_code, width: 6 },
  { header: 'Было', value: (r) => (r.stock_before === null ? '' : Number(r.stock_before)), width: 8 },
  { header: 'Стало', value: (r) => (r.stock_after === null ? '' : Number(r.stock_after)), width: 8 },
  { header: 'Компания / поставщик', value: (r) => r.company_name ?? r.supplier_name, width: 26 },
  { header: 'Получатель', value: (r) => r.recipient_name, width: 18 },
  { header: 'Накладная', value: (r) => r.invoice_number, width: 12 },
  { header: 'Сотрудник', value: (r) => r.created_by_name, width: 18 },
  { header: 'Статус', value: (r) => (r.reversed_by_id ? 'Сторнирована' : STATUS_LABEL[r.status]), width: 14 },
];

export default function OperationsList({ fixedType, title }: { fixedType?: OperationType[]; title: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [period, setPeriod] = useState<PeriodValue>({ key: 'month' });
  const [type, setType] = useState(params.get('type') ?? '');
  const [company, setCompany] = useState(params.get('company') ?? '');
  const [supplier, setSupplier] = useState(params.get('supplier') ?? '');
  const [user, setUser] = useState(params.get('user') ?? '');
  const [product, setProduct] = useState<StockRow | null>(null);
  const [num, setNum] = useState('');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<OperationRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [suppliers, setSuppliers] = useState<Company[]>([]);
  const [users, setUsers] = useState<Profile[]>([]);
  const dnum = useDebounced(num, 300);

  useEffect(() => {
    const s = createClient();
    s.from('companies').select('id,name').order('name').then(({ data }) => setCompanies((data as Company[]) ?? []));
    s.from('suppliers').select('id,name').order('name').then(({ data }) => setSuppliers((data as Company[]) ?? []));
    s.from('profiles').select('id,full_name').order('full_name').then(({ data }) => setUsers((data as Profile[]) ?? []));
    if (params.get('supplier') || params.get('company')) setPeriod({ key: 'all' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyFilters = (q: any, numberCol = 'number') => {
    let query = q;
    const s = safeSearch(dnum);
    if (s) query = query.ilike(numberCol, `%${s}%`);
    else {
      const { from, to } = periodRange(period.key, period.from, period.to);
      if (from) query = query.gte('occurred_at', from);
      if (to) query = query.lt('occurred_at', to);
    }
    if (fixedType) query = query.in('type', fixedType);
    else if (type) query = query.eq('type', type);
    if (company) query = query.eq('company_id', company);
    if (supplier) query = query.eq('supplier_id', supplier);
    if (user) query = query.eq('created_by', user);
    return query;
  };

  const load = async () => {
    setRows(null);
    const supabase = createClient();
    let q = supabase.from('v_operations').select('*', { count: 'exact' });
    if (product) {
      // последние 200 операций с этим товаром (ограничение длины запроса); полная история — в карточке товара
      const { data } = await applyFilters(supabase.from('v_operation_items').select('operation_id').eq('product_id', product.id))
        .order('occurred_at', { ascending: false }).limit(200);
      const ids = Array.from(new Set((data ?? []).map((d: { operation_id: string }) => d.operation_id)));
      if (!ids.length) { setRows([]); setTotal(0); return; }
      q = q.in('id', ids);
    }
    const fq = applyFilters(q);
    const { data, count } = await fq.order('occurred_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    setRows((data as OperationRow[]) ?? []);
    setTotal(count ?? 0);
  };

  useEffect(() => { setPage(0); }, [period, type, company, supplier, user, product, dnum]);
  useEffect(() => { load(); }, [period, type, company, supplier, user, product, dnum, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportRows = async () => {
    return fetchAll<OperationItemRow>(() => {
      let q = createClient().from('v_operation_items').select('*');
      if (product) q = q.eq('product_id', product.id);
      return applyFilters(q).order('occurred_at', { ascending: false }).order('id');
    });
  };

  return (
    <Card padded={false}>
      <div className="space-y-2 border-b border-slate-100 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PeriodFilter value={period} onChange={setPeriod} />
          <ExportButtons filename={title} title={title} columns={itemCols} getRows={exportRows} />
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={num} onChange={(e) => setNum(e.target.value)} placeholder="№ операции" className="pl-9" />
          </div>
          {!fixedType && (
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Все типы</option>
              {(Object.keys(OP_LABEL) as OperationType[]).map((t) => <option key={t} value={t}>{OP_LABEL[t]}</option>)}
            </Select>
          )}
          <Select value={company} onChange={(e) => setCompany(e.target.value)}>
            <option value="">Все компании</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          {(!fixedType || fixedType.includes('receipt')) && (
            <Select value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              <option value="">Все поставщики</option>{suppliers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}
          <Select value={user} onChange={(e) => setUser(e.target.value)}>
            <option value="">Все сотрудники</option>{users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
          </Select>
          {product ? (
            <div className="flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm">
              <span className="truncate">{product.name_ru}</span>
              <button onClick={() => setProduct(null)} aria-label="Сбросить"><X className="h-4 w-4" /></button>
            </div>
          ) : <ProductPicker onPick={setProduct} placeholder="Фильтр по товару" />}
        </div>
      </div>
      {rows === null ? <Spinner /> : (
        <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => router.push(`/operations/${r.id}`)} empty="Операций за выбранный период нет"
          mobile={(o) => (
            <div className="flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5"><OpBadge type={o.type} /><span className="font-medium">{o.number}</span>
                  {(o.status !== 'posted' || o.reversed_by_id) && <StatusBadge status={o.status} reversed={!!o.reversed_by_id} />}</div>
                <p className="mt-0.5 truncate text-xs text-slate-500">{o.company_name ?? o.supplier_name ?? o.reason ?? ''}</p>
                <p className="text-xs text-slate-400">{o.created_by_name}</p>
              </div>
              <div className="shrink-0 text-right text-xs text-slate-500"><p>{fmtDateTime(o.occurred_at)}</p><p>{o.items_count} поз. · {fmtQty(o.total_qty)}</p></div>
            </div>
          )}
          columns={[
            { header: '№', cell: (o) => <span className="whitespace-nowrap font-medium text-brand-800">{o.number}</span> },
            { header: 'Дата', cell: (o) => <span className="whitespace-nowrap">{fmtDateTime(o.occurred_at)}</span> },
            { header: 'Тип', cell: (o) => <OpBadge type={o.type} /> },
            { header: 'Компания / поставщик', cell: (o) => o.company_name ?? o.supplier_name ?? <span className="text-slate-400">{o.reason ?? '—'}</span> },
            { header: 'Позиций', className: 'text-right', cell: (o) => `${o.items_count} / ${fmtQty(o.total_qty)}` },
            { header: 'Сотрудник', cell: (o) => o.created_by_name },
            { header: 'Файлы', className: 'text-center', cell: (o) => (o.attachments_count ? `📎 ${o.attachments_count}` : '') },
            { header: 'Статус', cell: (o) => <StatusBadge status={o.status} reversed={!!o.reversed_by_id} /> },
          ]} />
      )}
      <Pager page={page} pageSize={PAGE} total={total} onPage={setPage} />
    </Card>
  );
}

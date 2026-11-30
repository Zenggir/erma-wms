'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime, OP_LABEL, periodRange, PERIOD_LABEL, ROLE_LABEL, STATUS_LABEL } from '@/lib/format';
import type { Column } from '@/lib/export';
import { fetchAll } from '@/lib/fetchAll';
import type { Company, OperationItemRow, OperationRow, Profile, StockRow } from '@/lib/types';
import { Button, Card, Empty, Field, PageHeader, Select, Spinner, cx } from '@/components/ui';
import { ExportButtons, PeriodFilter, type PeriodValue } from '@/components/Filters';
import ProductPicker from '@/components/ProductPicker';

type Need = 'period' | 'company' | 'product' | 'user' | 'check';
interface Report { key: string; title: string; needs: Need[]; columns: Column<any>[]; load: (f: Filters) => Promise<any[]> }
interface Filters { period: PeriodValue; company: string; product: StockRow | null; user: string; check: string }

const stockCols: Column<StockRow>[] = [
  { header: 'Артикул', value: (r) => r.sku, width: 14 },
  { header: 'Наименование', value: (r) => r.name_ru, width: 44 },
  { header: 'Категория', value: (r) => r.category_name, width: 20 },
  { header: 'Место', value: (r) => r.location_name, width: 16 },
  { header: 'Остаток', value: (r) => Number(r.qty_available), width: 10 },
  { header: 'Брак', value: (r) => Number(r.qty_damaged) || '', width: 8 },
  { header: 'Мин.', value: (r) => Number(r.min_qty) || '', width: 8 },
  { header: 'Ед.', value: (r) => r.unit_code, width: 6 },
];

const lineCols = (extra: Column<OperationItemRow>[] = []): Column<OperationItemRow>[] => [
  { header: 'Дата', value: (r) => fmtDateTime(r.occurred_at), width: 17 },
  { header: '№', value: (r) => r.number, width: 15 },
  { header: 'Товар', value: (r) => r.name_ru, width: 40 },
  { header: 'Артикул', value: (r) => r.sku, width: 12 },
  { header: 'Кол-во', value: (r) => Number(r.quantity), width: 9 },
  { header: 'Ед.', value: (r) => r.unit_code, width: 6 },
  ...extra,
  { header: 'Сотрудник', value: (r) => r.created_by_name, width: 18 },
];

function items(types: string[], f: Filters, extra?: (q: any) => any) {
  const { from, to } = periodRange(f.period.key, f.period.from, f.period.to);
  return fetchAll<OperationItemRow>(() => {
    let q: any = createClient().from('v_operation_items').select('*').in('type', types).eq('status', 'posted');
    if (from) q = q.gte('occurred_at', from);
    if (to) q = q.lt('occurred_at', to);
    if (extra) q = extra(q);
    return q.order('occurred_at', { ascending: false }).order('id');
  });
}
const stock = (status?: 'low' | 'out') => fetchAll<StockRow>(() => {
  let q = createClient().from('v_stock').select('*').eq('is_archived', false);
  if (status) q = q.eq('stock_status', status);
  return q.order('name_ru').order('id');
});

const REPORTS: Report[] = [
  { key: 'stock', title: '1. Текущие складские остатки', needs: [], columns: stockCols,
    load: () => stock() },
  { key: 'receipts', title: '2. Все поступления', needs: ['period'],
    columns: lineCols([{ header: 'Поставщик', value: (r) => r.supplier_name, width: 22 }, { header: 'Накладная', value: (r) => r.invoice_number, width: 12 },
      { header: 'Цена', value: (r) => (r.price === null ? '' : Number(r.price)), width: 10 }, { header: 'Статус', value: (r) => (r.reversed_by_id ? 'Сторнирована' : 'Проведена'), width: 12 }]),
    load: (f) => items(['receipt'], f) },
  { key: 'issues', title: '3. Все выдачи', needs: ['period', 'company'],
    columns: lineCols([{ header: 'Компания', value: (r) => r.company_name, width: 24 }, { header: 'Получатель', value: (r) => r.recipient_name, width: 18 },
      { header: 'Основание', value: (r) => r.basis, width: 14 }, { header: 'Статус', value: (r) => (r.reversed_by_id ? 'Сторнирована' : 'Проведена'), width: 12 }]),
    load: (f) => items(['issue'], f, (q) => (f.company ? q.eq('company_id', f.company) : q)) },
  { key: 'returns', title: '4. Возвраты', needs: ['period', 'company'],
    columns: lineCols([{ header: 'Компания', value: (r) => r.company_name, width: 24 }, { header: 'Состояние', value: (r) => (r.condition === 'damaged' ? 'Повреждён' : 'Исправен'), width: 12 },
      { header: 'Причина', value: (r) => r.reason, width: 24 }]),
    load: (f) => items(['return'], f, (q) => (f.company ? q.eq('company_id', f.company) : q)) },
  { key: 'product', title: '5. Движение конкретного товара', needs: ['product', 'period'],
    columns: [{ header: 'Тип', value: (r: OperationItemRow) => OP_LABEL[r.type], width: 13 }, ...lineCols([
      { header: 'Изменение', value: (r) => Number(r.delta), width: 10 }, { header: 'Было', value: (r) => Number(r.stock_before), width: 8 },
      { header: 'Стало', value: (r) => Number(r.stock_after), width: 8 }, { header: 'Контрагент', value: (r) => r.company_name ?? r.supplier_name ?? r.reason, width: 24 }])],
    load: (f) => (f.product ? items(['receipt', 'issue', 'return', 'adjustment', 'reversal', 'opening', 'transfer'], f, (q) => q.eq('product_id', f.product!.id)) : Promise.resolve([])) },
  { key: 'company', title: '6. История конкретной компании', needs: ['company', 'period'],
    columns: [{ header: 'Тип', value: (r: OperationItemRow) => OP_LABEL[r.type], width: 11 }, ...lineCols([{ header: 'Получатель', value: (r) => r.recipient_name, width: 18 }])],
    load: (f) => (f.company ? items(['issue', 'return'], f, (q) => q.eq('company_id', f.company).is('reversed_by_id', null)) : Promise.resolve([])) },
  { key: 'staff', title: '7. Работа складчика', needs: ['user', 'period'],
    columns: [
      { header: 'Дата', value: (r: OperationRow) => fmtDateTime(r.occurred_at), width: 17 }, { header: '№', value: (r: OperationRow) => r.number, width: 15 },
      { header: 'Тип', value: (r: OperationRow) => OP_LABEL[r.type], width: 13 }, { header: 'Контрагент', value: (r: OperationRow) => r.company_name ?? r.supplier_name ?? r.reason, width: 26 },
      { header: 'Позиций', value: (r: OperationRow) => r.items_count, width: 8 }, { header: 'Файлов', value: (r: OperationRow) => r.attachments_count, width: 8 },
      { header: 'Статус', value: (r: OperationRow) => (r.reversed_by_id ? 'Сторнирована' : STATUS_LABEL[r.status]), width: 14 },
      { header: 'Сотрудник', value: (r: OperationRow) => r.created_by_name, width: 18 }],
    load: (f) => {
      const { from, to } = periodRange(f.period.key, f.period.from, f.period.to);
      return fetchAll<OperationRow>(() => {
        let q: any = createClient().from('v_operations').select('*');
        if (from) q = q.gte('occurred_at', from);
        if (to) q = q.lt('occurred_at', to);
        if (f.user) q = q.eq('created_by', f.user);
        return q.order('occurred_at', { ascending: false }).order('id');
      });
    } },
  { key: 'low', title: '8. Товары с низким остатком', needs: [], columns: stockCols,
    load: () => stock('low') },
  { key: 'out', title: '9. Товары без наличия', needs: [], columns: stockCols,
    load: () => stock('out') },
  { key: 'inventory', title: '10. Результаты инвентаризации', needs: ['check'],
    columns: [
      { header: 'Товар', value: (r: any) => r.product?.name_ru, width: 44 }, { header: 'Артикул', value: (r: any) => r.product?.sku, width: 12 },
      { header: 'Учёт', value: (r: any) => Number(r.system_qty), width: 9 }, { header: 'Факт', value: (r: any) => (r.counted_qty === null ? 'не пересчитан' : Number(r.counted_qty)), width: 12 },
      { header: 'Разница', value: (r: any) => (r.diff === null ? '' : Number(r.diff)), width: 9 }, { header: 'Ед.', value: (r: any) => r.product?.unit_code, width: 6 },
      { header: 'Причина', value: (r: any) => r.reason, width: 22 }, { header: 'Комментарий', value: (r: any) => r.comment, width: 22 }],
    load: (f) => (f.check ? fetchAll<any>(() => createClient().from('inventory_items').select('*, product:products(name_ru,sku,unit_code)').eq('check_id', f.check).order('id')) : Promise.resolve([])) },
];

export default function ReportsPage() {
  const [key, setKey] = useState('stock');
  const [f, setF] = useState<Filters>({ period: { key: 'month' }, company: '', product: null, user: '', check: '' });
  const [rows, setRows] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<Profile[]>([]);
  const [checks, setChecks] = useState<{ id: string; number: string; started_at: string }[]>([]);
  const report = REPORTS.find((r) => r.key === key)!;

  useEffect(() => {
    const s = createClient();
    s.from('companies').select('id,name').order('name').then(({ data }) => setCompanies((data as Company[]) ?? []));
    s.from('profiles').select('id,full_name,role').order('full_name').then(({ data }) => setUsers((data as Profile[]) ?? []));
    s.from('inventory_checks').select('id,number,started_at').order('started_at', { ascending: false }).then(({ data }) => setChecks(data ?? []));
  }, []);

  const build = async () => { setBusy(true); try { setRows(await report.load(f)); } finally { setBusy(false); } };
  useEffect(() => { setRows(null); }, [key]);

  const subtitle = [
    report.needs.includes('period') && `Период: ${PERIOD_LABEL[f.period.key]}${f.period.key === 'custom' ? ` ${f.period.from ?? ''} — ${f.period.to ?? ''}` : ''}`,
    f.company && report.needs.includes('company') && companies.find((c) => c.id === f.company)?.name,
    f.product && report.needs.includes('product') && f.product.name_ru,
    f.user && report.needs.includes('user') && users.find((u) => u.id === f.user)?.full_name,
  ].filter(Boolean).join(' · ');

  return (
    <div className="space-y-4">
      <PageHeader title="Отчёты" subtitle="Формирование, экспорт в Excel / PDF и печать" />
      <div className="grid gap-4 lg:grid-cols-4">
        <Card padded={false} className="lg:col-span-1">
          <ul className="divide-y divide-slate-100">
            {REPORTS.map((r) => (
              <li key={r.key}><button onClick={() => setKey(r.key)} className={cx('w-full px-4 py-2.5 text-left text-sm', key === r.key ? 'bg-brand-50 font-medium text-brand-800' : 'hover:bg-slate-50')}>{r.title}</button></li>
            ))}
          </ul>
        </Card>
        <div className="space-y-4 lg:col-span-3">
          <Card title={report.title}>
            <div className="grid gap-3 md:grid-cols-2">
              {report.needs.includes('period') && <div className="md:col-span-2"><PeriodFilter value={f.period} onChange={(period) => setF({ ...f, period })} /></div>}
              {report.needs.includes('company') && (
                <Field label="Компания"><Select value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })}>
                  <option value="">{key === 'company' ? '— выберите —' : 'Все компании'}</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select></Field>
              )}
              {report.needs.includes('product') && (
                <Field label="Товар">{f.product
                  ? <div className="flex items-center justify-between rounded-lg bg-brand-50 px-3 py-2 text-sm">{f.product.name_ru}<button onClick={() => setF({ ...f, product: null })} className="text-brand-700">изменить</button></div>
                  : <ProductPicker onPick={(product) => setF({ ...f, product })} />}</Field>
              )}
              {report.needs.includes('user') && (
                <Field label="Сотрудник"><Select value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })}>
                  <option value="">Все сотрудники</option>{users.map((u) => <option key={u.id} value={u.id}>{u.full_name} ({ROLE_LABEL[u.role]})</option>)}
                </Select></Field>
              )}
              {report.needs.includes('check') && (
                <Field label="Инвентаризация"><Select value={f.check} onChange={(e) => setF({ ...f, check: e.target.value })}>
                  <option value="">— выберите —</option>{checks.map((c) => <option key={c.id} value={c.id}>{c.number} от {fmtDateTime(c.started_at)}</option>)}
                </Select></Field>
              )}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <Button onClick={build} loading={busy}><FileSpreadsheet className="h-4 w-4" />Сформировать</Button>
              {rows && rows.length > 0 && <ExportButtons filename={report.title.replace(/^\d+\.\s*/, '')} title={report.title.replace(/^\d+\.\s*/, '')} subtitle={subtitle} columns={report.columns} getRows={() => rows} />}
            </div>
          </Card>

          {busy ? <Spinner /> : rows && (
            <Card padded={false} title={`Строк: ${rows.length}`}>
              <div className="print-only p-4"><h2 className="text-lg font-semibold">{report.title}</h2><p className="text-xs">{subtitle}</p></div>
              {rows.length === 0 ? <Empty title="Нет данных по выбранным условиям" /> : (
                <div className="max-h-[70vh] overflow-auto print:max-h-none">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="sticky top-0 bg-slate-50"><tr>{report.columns.map((c) => <th key={c.header} className="whitespace-nowrap px-2 py-2 text-left font-semibold text-slate-600">{c.header}</th>)}</tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.slice(0, 1000).map((r, i) => (
                        <tr key={i}>{report.columns.map((c) => { const v = c.value(r); return <td key={c.header} className={cx('px-2 py-1.5', typeof v === 'number' && 'text-right')}>{v === null || v === undefined ? '' : typeof v === 'number' ? v.toLocaleString('ru-RU') : v}</td>; })}</tr>
                      ))}
                    </tbody>
                  </table>
                  {rows.length > 1000 && <p className="p-3 text-xs text-slate-500">Показаны первые 1000 строк. Полный отчёт — в Excel/PDF.</p>}
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

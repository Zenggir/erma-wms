'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Pencil, PackageMinus } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime, fmtQty, OP_LABEL, periodRange } from '@/lib/format';
import { useCan } from '@/lib/hooks';
import { fetchAll } from '@/lib/fetchAll';
import type { Column } from '@/lib/export';
import type { Company, OperationItemRow } from '@/lib/types';
import { Alert, Button, Card, DataTable, LinkButton, OpBadge, PageHeader, Spinner } from '@/components/ui';
import { EntityForm } from '@/components/EntityPicker';
import { AttachmentGallery } from '@/components/Files';
import { ExportButtons, PeriodFilter, type PeriodValue } from '@/components/Filters';

const cols: Column<OperationItemRow>[] = [
  { header: 'Дата', value: (r) => fmtDateTime(r.occurred_at), width: 17 },
  { header: '№ операции', value: (r) => r.number, width: 16 },
  { header: 'Тип', value: (r) => OP_LABEL[r.type], width: 11 },
  { header: 'Товар', value: (r) => r.name_ru, width: 42 },
  { header: 'Артикул', value: (r) => r.sku, width: 12 },
  { header: 'Кол-во', value: (r) => (r.type === 'return' ? -Number(r.quantity) : Number(r.quantity)), width: 9 },
  { header: 'Ед.', value: (r) => r.unit_code, width: 6 },
  { header: 'Получатель', value: (r) => r.recipient_name, width: 20 },
  { header: 'Оформил', value: (r) => r.created_by_name, width: 18 },
];

export default function CompanyPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const can = useCan();
  const [c, setC] = useState<Company | null>(null);
  const [rows, setRows] = useState<OperationItemRow[] | null>(null);
  const [period, setPeriod] = useState<PeriodValue>({ key: 'all' });
  const [edit, setEdit] = useState(false);
  const [view, setView] = useState<'products' | 'lines'>('products');

  useEffect(() => {
    createClient().from('companies').select('*').eq('id', id).maybeSingle().then(({ data }) => setC(data as Company));
  }, [id]);

  useEffect(() => {
    setRows(null);
    const { from, to } = periodRange(period.key, period.from, period.to);
    const build = () => {
      let q = createClient().from('v_operation_items').select('*').eq('company_id', id).in('type', ['issue', 'return'])
        .eq('status', 'posted').is('reversed_by_id', null);
      if (from) q = q.gte('occurred_at', from);
      if (to) q = q.lt('occurred_at', to);
      return q.order('occurred_at', { ascending: false }).order('id');
    };
    fetchAll<OperationItemRow>(build).then(setRows).catch(() => setRows([]));
  }, [id, period]);

  const byProduct = useMemo(() => {
    const m = new Map<string, { product_id: string; name: string; sku: string | null; unit: string; issued: number; returned: number; last: string }>();
    for (const r of rows ?? []) {
      const e = m.get(r.product_id) ?? { product_id: r.product_id, name: r.name_ru, sku: r.sku, unit: r.unit_code, issued: 0, returned: 0, last: r.occurred_at };
      if (r.type === 'issue') e.issued += Number(r.quantity); else e.returned += Number(r.quantity);
      if (r.occurred_at > e.last) e.last = r.occurred_at;
      m.set(r.product_id, e);
    }
    return Array.from(m.values()).sort((a, b) => b.issued - a.issued);
  }, [rows]);
  const opIds = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.operation_id))), [rows]);
  const opsCount = opIds.length;

  if (c === null) return <Spinner />;
  if (!c) return <Alert>Компания не найдена</Alert>;

  return (
    <div className="space-y-5">
      <PageHeader title={c.name} back="/companies" subtitle={c.bin ? `БИН ${c.bin}` : undefined}
        actions={<>
          {can.operate && <LinkButton href="/issues/new"><PackageMinus className="h-4 w-4" />Выдача</LinkButton>}
          {can.admin && <Button variant="secondary" onClick={() => setEdit(true)}><Pencil className="h-4 w-4" />Изменить</Button>}
        </>} />

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Контакты">
          <dl className="space-y-2 text-sm">
            {[['Контактное лицо', c.contact_person], ['Телефон', c.phone], ['Адрес', c.address], ['Комментарий', c.comment]].map(([k, v]) => (
              <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium">{v || '—'}</dd></div>
            ))}
          </dl>
        </Card>
        <Card title="Итоги за период" className="lg:col-span-2">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Операций</p><p className="text-2xl font-semibold">{opsCount}</p></div>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Наименований</p><p className="text-2xl font-semibold">{byProduct.length}</p></div>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Возвратов</p><p className="text-2xl font-semibold">{new Set((rows ?? []).filter((r) => r.type === 'return').map((r) => r.operation_id)).size}</p></div>
          </div>
        </Card>
      </div>

      <Card padded={false} title="Полученные товары"
        actions={<ExportButtons filename={`Компания ${c.name}`} title={`История получений: ${c.name}`} subtitle={c.bin ? `БИН ${c.bin}` : undefined} columns={cols} getRows={() => rows ?? []} />}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-3">
          <PeriodFilter value={period} onChange={setPeriod} />
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-xs">
            <button className={`rounded-md px-2.5 py-1 ${view === 'products' ? 'bg-white shadow-sm' : ''}`} onClick={() => setView('products')}>По товарам</button>
            <button className={`rounded-md px-2.5 py-1 ${view === 'lines' ? 'bg-white shadow-sm' : ''}`} onClick={() => setView('lines')}>Все операции</button>
          </div>
        </div>
        {rows === null ? <Spinner /> : view === 'products' ? (
          <DataTable rows={byProduct} rowKey={(r) => r.product_id} onRowClick={(r) => router.push(`/products/${r.product_id}`)} empty="Выдач за период не было"
            columns={[
              { header: 'Товар', cell: (r) => <div><p className="font-medium">{r.name}</p>{r.sku && <p className="text-xs text-slate-500">арт. {r.sku}</p>}</div> },
              { header: 'Выдано', className: 'text-right', cell: (r) => `${fmtQty(r.issued)} ${r.unit}` },
              { header: 'Возвращено', className: 'text-right', cell: (r) => (r.returned ? `${fmtQty(r.returned)} ${r.unit}` : '—') },
              { header: 'Итого получено', className: 'text-right font-semibold', cell: (r) => `${fmtQty(r.issued - r.returned)} ${r.unit}` },
              { header: 'Последняя выдача', cell: (r) => fmtDateTime(r.last) },
            ]} />
        ) : (
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => router.push(`/operations/${r.operation_id}`)} empty="Операций за период нет"
            mobile={(r) => (
              <div className="flex justify-between gap-2 text-sm">
                <div><div className="flex items-center gap-2"><OpBadge type={r.type} /><span className="font-medium">{r.number}</span></div><p className="mt-0.5 text-xs">{r.name_ru}</p><p className="text-xs text-slate-500">{fmtDateTime(r.occurred_at)} · {r.created_by_name}</p></div>
                <p className="font-semibold">{r.type === 'return' ? '−' : ''}{fmtQty(r.quantity)} {r.unit_code}</p>
              </div>
            )}
            columns={[
              { header: 'Дата', cell: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.occurred_at)}</span> },
              { header: 'Операция', cell: (r) => <div className="flex items-center gap-2"><OpBadge type={r.type} /><Link href={`/operations/${r.operation_id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-brand-700">{r.number}</Link></div> },
              { header: 'Товар', cell: (r) => r.name_ru },
              { header: 'Кол-во', className: 'text-right', cell: (r) => `${r.type === 'return' ? '−' : ''}${fmtQty(r.quantity)} ${r.unit_code}` },
              { header: 'Получатель', cell: (r) => r.recipient_name ?? '—' },
              { header: 'Оформил', cell: (r) => r.created_by_name },
            ]} />
        )}
      </Card>

      <Card><AttachmentGallery link={{ operation_ids: opIds }} title="Фотографии и документы по операциям" canUpload={false} /></Card>
      <EntityForm table="companies" open={edit} initial={c} onClose={() => setEdit(false)} onSaved={(n) => { setC(n); setEdit(false); }} />
    </div>
  );
}

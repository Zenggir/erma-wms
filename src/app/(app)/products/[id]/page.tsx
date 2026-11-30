'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Pencil, Archive, ArchiveRestore, PackagePlus, PackageMinus, SlidersHorizontal, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, fmtDateTime, fmtQty, OP_LABEL } from '@/lib/format';
import { humanError } from '@/lib/rpc';
import { useCan } from '@/lib/hooks';
import type { OperationItemRow, StockRow } from '@/lib/types';
import type { Column } from '@/lib/export';
import { Button, Card, DataTable, LinkButton, OpBadge, PageHeader, Spinner, StockBadge, Alert } from '@/components/ui';
import { AttachmentGallery } from '@/components/Files';
import { ExportButtons } from '@/components/Filters';

const histCols: Column<OperationItemRow>[] = [
  { header: 'Дата', value: (r) => fmtDateTime(r.occurred_at), width: 17 },
  { header: '№ операции', value: (r) => r.number, width: 16 },
  { header: 'Тип', value: (r) => OP_LABEL[r.type], width: 14 },
  { header: 'Контрагент', value: (r) => r.company_name ?? r.supplier_name ?? r.reason ?? '', width: 28 },
  { header: 'Изменение', value: (r) => Number(r.delta), width: 11 },
  { header: 'Было', value: (r) => (r.stock_before === null ? '' : Number(r.stock_before)), width: 9 },
  { header: 'Стало', value: (r) => (r.stock_after === null ? '' : Number(r.stock_after)), width: 9 },
  { header: 'Сотрудник', value: (r) => r.created_by_name, width: 18 },
];

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const can = useCan();
  const [p, setP] = useState<StockRow | null>(null);
  const [hist, setHist] = useState<OperationItemRow[] | null>(null);
  const [qr, setQr] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    const s = createClient();
    s.from('v_stock').select('*').eq('id', id).maybeSingle().then(({ data, error }) => {
      if (error || !data) { setErr('Товар не найден'); return; }
      const prod = data as StockRow;
      setP(prod);
      QRCode.toDataURL(`${window.location.origin}/q/${prod.qr_token}`, { margin: 1, width: 240 }).then(setQr);
    });
    s.from('v_operation_items').select('*').eq('product_id', id).eq('status', 'posted')
      .order('occurred_at', { ascending: false }).limit(300).then(({ data }) => setHist((data as OperationItemRow[]) ?? []));
  };
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleArchive = async () => {
    if (!p) return;
    if (!p.is_archived && Number(p.qty_available) > 0 && !confirm(`На складе ещё ${fmtQty(p.qty_available)} ${p.unit_code}. Всё равно отправить в архив?`)) return;
    const { error } = await createClient().from('products').update({ is_archived: !p.is_archived }).eq('id', p.id);
    if (error) alert(humanError(error)); else load();
  };

  if (err) return <Alert>{err}</Alert>;
  if (!p) return <Spinner />;

  return (
    <div className="space-y-5">
      <PageHeader title={p.name_ru} back="/products"
        subtitle={[p.sku && `Артикул ${p.sku}`, p.name_zh].filter(Boolean).join(' · ') || undefined}
        actions={<>
          {can.operate && !p.is_archived && <>
            <LinkButton href={`/receipts/new?product=${p.id}`} variant="success"><PackagePlus className="h-4 w-4" />Приход</LinkButton>
            <LinkButton href={`/issues/new?product=${p.id}`}><PackageMinus className="h-4 w-4" />Выдача</LinkButton>
            <LinkButton href={`/adjustments?product=${p.id}`} variant="secondary"><SlidersHorizontal className="h-4 w-4" />Корректировка</LinkButton>
          </>}
          {can.admin && <>
            <LinkButton href={`/products/${p.id}/edit`} variant="secondary"><Pencil className="h-4 w-4" />Изменить</LinkButton>
            <Button variant="secondary" onClick={toggleArchive}>
              {p.is_archived ? <><ArchiveRestore className="h-4 w-4" />Вернуть из архива</> : <><Archive className="h-4 w-4" />В архив</>}
            </Button>
          </>}
        </>} />

      {p.is_archived && <Alert kind="warning">Товар в архиве — он скрыт из каталога и недоступен для операций.</Alert>}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Карточка товара">
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Доступно</p><p className="text-2xl font-semibold">{fmtQty(p.qty_available)} <span className="text-sm font-normal">{p.unit_code}</span></p></div>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Брак</p><p className="text-2xl font-semibold text-rose-600">{fmtQty(p.qty_damaged)}</p></div>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Мин. остаток</p><p className="text-2xl font-semibold">{fmtQty(p.min_qty)}</p></div>
            <div className="flex items-center justify-center rounded-lg bg-slate-50 p-3"><StockBadge status={p.stock_status} /></div>
          </div>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {[
              ['Категория', p.category_name], ['Тип оборудования', p.equipment_name],
              ['Место хранения', [p.location_name, p.location_note].filter(Boolean).join(', ')],
              ['Доп. наименование', p.name_extra], ['Дата создания', fmtDate(p.created_at)],
              ['Последнее поступление', fmtDateTime(p.last_receipt_at)],
            ].map(([k, v]) => (
              <div key={k as string}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium text-slate-900">{v || '—'}</dd></div>
            ))}
          </dl>
          {p.specs && <div className="mt-4"><p className="text-xs text-slate-500">Техническая характеристика</p><p className="whitespace-pre-line text-sm">{p.specs}</p></div>}
          {p.description && <div className="mt-3"><p className="text-xs text-slate-500">Описание</p><p className="whitespace-pre-line text-sm">{p.description}</p></div>}
          <div className="mt-5 border-t border-slate-100 pt-4">
            <AttachmentGallery link={{ product_id: p.id }} kind="product_photo" title="Фотографии товара" />
          </div>
        </Card>

        <Card title="QR-код товара">
          <div className="flex flex-col items-center gap-3 text-center">
            {qr && <img src={qr} alt="QR" className="h-48 w-48" />}
            <p className="text-xs text-slate-500">Код содержит только ссылку на карточку — без остатков и цен.</p>
            <LinkButton href={`/products/labels?ids=${p.id}`} variant="secondary" size="sm"><Printer className="h-4 w-4" />Печать наклейки</LinkButton>
          </div>
        </Card>
      </div>

      <Card title="История движения" padded={false}
        actions={<ExportButtons filename={`Движение ${p.sku ?? p.name_ru}`} title={`Движение товара: ${p.name_ru}`} columns={histCols} getRows={() => hist ?? []} print={false} />}>
        {hist === null ? <Spinner /> : (
          <DataTable rows={hist} rowKey={(r) => r.id} onRowClick={(r) => router.push(`/operations/${r.operation_id}`)} empty="Движений ещё не было"
            mobile={(r) => (
              <div className="flex items-start justify-between gap-2 text-sm">
                <div><div className="flex items-center gap-2"><OpBadge type={r.type} /><span className="font-medium">{r.number}</span></div>
                  <p className="mt-0.5 text-xs text-slate-500">{fmtDateTime(r.occurred_at)} · {r.company_name ?? r.supplier_name ?? r.created_by_name}</p></div>
                <div className="text-right"><p className={Number(r.delta) > 0 ? 'font-semibold text-emerald-600' : 'font-semibold text-rose-600'}>{Number(r.delta) > 0 ? '+' : ''}{fmtQty(r.delta)}</p>
                  <p className="text-xs text-slate-500">{fmtQty(r.stock_before)} → {fmtQty(r.stock_after)}</p></div>
              </div>
            )}
            columns={[
              { header: 'Дата', cell: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.occurred_at)}</span> },
              { header: 'Операция', cell: (r) => <div className="flex items-center gap-2"><OpBadge type={r.type} /><Link href={`/operations/${r.operation_id}`} className="font-medium text-brand-700 hover:underline" onClick={(e) => e.stopPropagation()}>{r.number}</Link></div> },
              { header: 'Контрагент / причина', cell: (r) => r.company_name ?? r.supplier_name ?? r.reason ?? '—' },
              { header: 'Изменение', className: 'text-right', cell: (r) => <span className={Number(r.delta) > 0 ? 'font-semibold text-emerald-600' : 'font-semibold text-rose-600'}>{Number(r.delta) > 0 ? '+' : ''}{fmtQty(r.delta)}{r.stock_kind === 'damaged' && ' (брак)'}</span> },
              { header: 'Было → стало', className: 'text-right whitespace-nowrap', cell: (r) => `${fmtQty(r.stock_before)} → ${fmtQty(r.stock_after)}` },
              { header: 'Сотрудник', cell: (r) => r.created_by_name },
            ]} />
        )}
      </Card>
    </div>
  );
}

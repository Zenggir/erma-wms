'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Printer, RotateCcw, Undo2, Check, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime, fmtMoney, fmtQty, newRequestId, OP_LABEL } from '@/lib/format';
import { rpc } from '@/lib/rpc';
import { useCan } from '@/lib/hooks';
import type { OperationItemRow, OperationRow } from '@/lib/types';
import { Alert, Button, Card, Field, LinkButton, Modal, OpBadge, PageHeader, Spinner, StatusBadge, Textarea } from '@/components/ui';
import { AttachmentGallery } from '@/components/Files';

export default function OperationPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const [op, setOp] = useState<OperationRow | null>(null);
  const [items, setItems] = useState<OperationItemRow[]>([]);
  const [related, setRelated] = useState<OperationRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState<null | 'reverse' | 'approve' | 'reject'>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [reqId] = useState(newRequestId);

  const load = () => {
    const s = createClient();
    s.from('v_operations').select('*').eq('id', id).maybeSingle().then(({ data }) => (data ? setOp(data as OperationRow) : setErr('Операция не найдена')));
    s.from('v_operation_items').select('*').eq('operation_id', id).order('line_no').then(({ data }) => setItems((data as OperationItemRow[]) ?? []));
    s.from('v_operations').select('*').eq('related_operation_id', id).order('occurred_at').then(({ data }) => setRelated((data as OperationRow[]) ?? []));
  };
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async () => {
    if (!op) return;
    setBusy(true);
    try {
      if (modal === 'reverse') await rpc('reverse_operation', { p_operation_id: op.id, p_reason: text, p_client_request_id: reqId });
      if (modal === 'approve' || modal === 'reject') await rpc('decide_adjustment', { p_operation_id: op.id, p_approve: modal === 'approve', p_comment: text || null });
      setModal(null); setText(''); load();
    } catch (e) { alert((e as Error).message); }
    finally { setBusy(false); }
  };

  if (err) return <Alert>{err}</Alert>;
  if (!op) return <Spinner />;

  const canReverse = can.admin && op.status === 'posted' && !op.reversed_by_id && op.type !== 'reversal';
  const hasPrice = items.some((i) => i.price !== null);
  const total = items.reduce((a, i) => a + (i.price ? Number(i.price) * Number(i.quantity) : 0), 0);

  return (
    <div className="space-y-5">
      <PageHeader back="/operations"
        title={<span className="flex flex-wrap items-center gap-2">{OP_LABEL[op.type]} {op.number}</span>}
        subtitle={`${fmtDateTime(op.occurred_at)} · ${op.created_by_name ?? ''}`}
        actions={<div className="flex flex-wrap gap-2 no-print">
          <Button variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" />Печать</Button>
          {op.type === 'issue' && can.operate && op.status === 'posted' && !op.reversed_by_id &&
            <LinkButton href={`/returns/new?issue=${op.id}`} variant="secondary"><Undo2 className="h-4 w-4" />Оформить возврат</LinkButton>}
          {canReverse && <Button variant="danger" onClick={() => setModal('reverse')}><RotateCcw className="h-4 w-4" />Сторно</Button>}
          {op.type === 'adjustment' && op.status === 'pending' && can.approve && <>
            <Button variant="success" onClick={() => setModal('approve')}><Check className="h-4 w-4" />Подтвердить</Button>
            <Button variant="danger" onClick={() => setModal('reject')}><X className="h-4 w-4" />Отклонить</Button>
          </>}
        </div>} />

      <div className="flex flex-wrap gap-2"><OpBadge type={op.type} /><StatusBadge status={op.status} reversed={!!op.reversed_by_id} /></div>

      {op.reversed_by_id && <Alert kind="warning">Операция отменена сторнирующей операцией <Link className="font-medium underline" href={`/operations/${op.reversed_by_id}`}>{op.reversed_by_number}</Link>. Остатки возвращены.</Alert>}
      {op.status === 'pending' && <Alert kind="warning">Корректировка ожидает подтверждения руководителя или администратора. Остатки пока не изменены.</Alert>}
      {op.status === 'rejected' && <Alert>Корректировка отклонена{op.decision_comment ? `: ${op.decision_comment}` : ''}.</Alert>}

      <Card title="Реквизиты">
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {([
            ['Номер', op.number], ['Дата и время', fmtDateTime(op.occurred_at)], ['Склад', op.warehouse_name],
            ['Компания', op.company_name && <Link key="c" href={`/companies/${op.company_id}`} className="text-brand-700 hover:underline">{op.company_name}</Link>],
            ['БИН', op.company_bin], ['Поставщик', op.supplier_name], ['Получатель', op.recipient_name], ['Телефон', op.recipient_phone],
            ['Основание', op.basis], ['Накладная', op.invoice_number], ['Причина', op.reason], ['Комментарий', op.comment],
            ['Связанная операция', op.related_operation_id && <Link key="r" href={`/operations/${op.related_operation_id}`} className="text-brand-700 hover:underline">{op.related_number}</Link>],
            ['Оформил', op.created_by_name],
            ['Решение', op.decided_by_name && `${op.decided_by_name}, ${fmtDateTime(op.decided_at)}${op.decision_comment ? ` — ${op.decision_comment}` : ''}`],
          ] as [string, ReactNode][]).filter(([, v]) => v).map(([k, v]) => (
            <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium text-slate-900">{v}</dd></div>
          ))}
        </dl>
      </Card>

      <Card title={`Товары (${items.length})`} padded={false}>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left">№</th><th className="px-3 py-2 text-left">Товар</th>
                <th className="px-3 py-2 text-right">Кол-во</th>
                {hasPrice && <th className="px-3 py-2 text-right">Цена</th>}
                <th className="px-3 py-2 text-right">Остаток до → после</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="px-3 py-2 text-slate-400">{i.line_no}</td>
                  <td className="px-3 py-2">
                    <Link href={`/products/${i.product_id}`} className="font-medium text-slate-900 hover:text-brand-700">{i.name_ru}</Link>
                    <p className="text-xs text-slate-500">{[i.sku && `арт. ${i.sku}`, i.condition === 'damaged' && 'повреждён → брак', i.stock_kind === 'damaged' && i.condition !== 'damaged' && 'брак', i.comment].filter(Boolean).join(' · ')}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">
                    <span className={Number(i.delta) > 0 ? 'text-emerald-700' : 'text-rose-700'}>{Number(i.delta) > 0 ? '+' : '−'}{fmtQty(i.quantity)}</span> {i.unit_code}
                  </td>
                  {hasPrice && <td className="whitespace-nowrap px-3 py-2 text-right">{fmtMoney(i.price)}</td>}
                  <td className="whitespace-nowrap px-3 py-2 text-right text-slate-600">{i.stock_before === null ? '—' : `${fmtQty(i.stock_before)} → ${fmtQty(i.stock_after)}`}</td>
                </tr>
              ))}
            </tbody>
            {hasPrice && total > 0 && <tfoot><tr><td colSpan={3} className="px-3 py-2 text-right text-sm font-medium">Итого:</td><td className="px-3 py-2 text-right font-semibold">{fmtMoney(total)}</td><td /></tr></tfoot>}
          </table>
        </div>
      </Card>

      {related.length > 0 && (
        <Card title="Связанные операции" padded={false}>
          <ul className="divide-y divide-slate-100">
            {related.map((r) => (
              <li key={r.id}><Link href={`/operations/${r.id}`} className="flex items-center justify-between px-4 py-3 text-sm hover:bg-slate-50">
                <span className="flex items-center gap-2"><OpBadge type={r.type} /><b>{r.number}</b> {r.reason}</span>
                <span className="text-xs text-slate-500">{fmtDateTime(r.occurred_at)}</span>
              </Link></li>
            ))}
          </ul>
        </Card>
      )}

      <Card><AttachmentGallery link={{ operation_id: op.id }} kind="document" /></Card>

      <div className="print-only mt-10 text-sm">
        <div className="grid grid-cols-2 gap-10">
          <p>Сдал: ____________________ / {op.type === 'issue' ? op.created_by_name : ''}</p>
          <p>Принял: ____________________ / {op.type === 'issue' ? op.recipient_name : op.created_by_name}</p>
        </div>
      </div>

      <Modal open={!!modal} onClose={() => setModal(null)}
        title={modal === 'reverse' ? `Сторно операции ${op.number}` : modal === 'approve' ? 'Подтвердить корректировку' : 'Отклонить корректировку'}
        footer={<><Button variant="secondary" onClick={() => setModal(null)}>Отмена</Button>
          <Button variant={modal === 'approve' ? 'success' : 'danger'} loading={busy} onClick={act}
            disabled={(modal === 'reverse' || modal === 'reject') && !text.trim()}>
            {modal === 'reverse' ? 'Сторнировать' : modal === 'approve' ? 'Подтвердить' : 'Отклонить'}
          </Button></>}>
        {modal === 'reverse' && <Alert kind="warning">Будет создана обратная операция: все движения этой операции отменятся. Исходная запись останется в истории с пометкой «Сторнирована».</Alert>}
        <Field label={modal === 'approve' ? 'Комментарий (необязательно)' : 'Причина'} required={modal !== 'approve'} className="mt-3">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </Field>
      </Modal>
    </div>
  );
}

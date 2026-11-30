'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime, fmtQty, newRequestId } from '@/lib/format';
import { submitOperation, UncertainNetworkError } from '@/lib/rpc';
import { useCan } from '@/lib/hooks';
import type { OperationRow, StockRow } from '@/lib/types';
import { Alert, Button, Card, DataTable, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge } from '@/components/ui';
import ProductPicker from '@/components/ProductPicker';

interface AdjLine { product: StockRow; delta: string; kind: 'available' | 'damaged' }

function AdjustmentsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const can = useCan();
  const [rows, setRows] = useState<OperationRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<AdjLine[]>([]);
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [reqId, setReqId] = useState(newRequestId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    createClient().from('v_operations').select('*').eq('type', 'adjustment').order('status', { ascending: true })
      .order('occurred_at', { ascending: false }).limit(200).then(({ data }) => {
        const list = (data as OperationRow[]) ?? [];
        setRows([...list.filter((r) => r.status === 'pending'), ...list.filter((r) => r.status !== 'pending')]);
      });
  };
  useEffect(load, []);
  useEffect(() => {
    const pid = params.get('product');
    if (pid && can.operate) createClient().from('v_stock').select('*').eq('id', pid).single().then(({ data }) => {
      if (data) { setLines([{ product: data as StockRow, delta: '', kind: 'available' }]); setOpen(true); }
    });
  }, [params, can.operate]);

  const submit = async () => {
    setErr(null);
    if (!lines.length) { setErr('Добавьте товар'); return; }
    if (!reason.trim()) { setErr('Укажите причину'); return; }
    for (const l of lines) {
      const d = Number(l.delta.replace(',', '.'));
      if (!d || Number.isNaN(d)) { setErr(`«${l.product.name_ru}»: укажите изменение, например −2 или +5`); return; }
      const base = l.kind === 'available' ? Number(l.product.qty_available) : Number(l.product.qty_damaged);
      if (base + d < 0) { setErr(`«${l.product.name_ru}»: остаток не может стать отрицательным (сейчас ${fmtQty(base)})`); return; }
    }
    setBusy(true);
    try {
      await submitOperation('request_adjustment', {
        client_request_id: reqId, reason, comment,
        items: lines.map((l) => ({ product_id: l.product.id, delta: l.delta.replace(',', '.').replace('−', '-'), stock_kind: l.kind })),
      });
      setOpen(false); setLines([]); setReason(''); setComment(''); setReqId(newRequestId()); load();
    } catch (e) {
      setErr(e instanceof UncertainNetworkError ? e.message : (e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title="Корректировки остатков"
        subtitle="Изменение остатков вне прихода/выдачи — только с причиной и после подтверждения руководителем или администратором"
        actions={can.operate && <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />Запрос на корректировку</Button>} />
      <Card padded={false}>
        {rows === null ? <Spinner /> : (
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => router.push(`/operations/${r.id}`)} empty="Корректировок нет"
            mobile={(r) => <div className="flex justify-between gap-2 text-sm"><div><p className="font-medium">{r.number}</p><p className="text-xs text-slate-500">{r.reason}</p><p className="text-xs text-slate-400">{fmtDateTime(r.occurred_at)} · {r.created_by_name}</p></div><StatusBadge status={r.status} reversed={!!r.reversed_by_id} /></div>}
            columns={[
              { header: '№', cell: (r) => <span className="font-medium">{r.number}</span> },
              { header: 'Дата', cell: (r) => fmtDateTime(r.occurred_at) },
              { header: 'Причина', cell: (r) => r.reason },
              { header: 'Позиций', className: 'text-right', cell: (r) => r.items_count },
              { header: 'Запросил', cell: (r) => r.created_by_name },
              { header: 'Решение', cell: (r) => (r.decided_by_name ? `${r.decided_by_name}${r.decision_comment ? ': ' + r.decision_comment : ''}` : '—') },
              { header: 'Статус', cell: (r) => <StatusBadge status={r.status} reversed={!!r.reversed_by_id} /> },
            ]} />
        )}
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title="Запрос на корректировку" wide
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Отмена</Button><Button onClick={submit} loading={busy}>Отправить на подтверждение</Button></>}>
        <div className="space-y-4">
          {err && <Alert>{err}</Alert>}
          <ProductPicker onPick={(p) => !lines.some((l) => l.product.id === p.id) && setLines([...lines, { product: p, delta: '', kind: 'available' }])} />
          <ul className="divide-y divide-slate-100">
            {lines.map((l, i) => (
              <li key={l.product.id} className="flex flex-wrap items-end gap-2 py-3">
                <div className="min-w-[12rem] flex-1">
                  <p className="font-medium">{l.product.name_ru}</p>
                  <p className="text-xs text-slate-500">доступно {fmtQty(l.product.qty_available)} · брак {fmtQty(l.product.qty_damaged)} {l.product.unit_code}</p>
                </div>
                <Select value={l.kind} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, kind: e.target.value as AdjLine['kind'] } : x)))} className="w-36">
                  <option value="available">Доступный</option><option value="damaged">Брак</option>
                </Select>
                <Input value={l.delta} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, delta: e.target.value } : x)))} placeholder="−2 или +5" className="w-28" />
                <button onClick={() => setLines(lines.filter((_, j) => j !== i))} className="p-2 text-slate-400 hover:text-rose-600" aria-label="Удалить"><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
          <Field label="Причина" required><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Пересчёт, порча, списание брака…" /></Field>
          <Field label="Комментарий"><Input value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
          <p className="text-xs text-slate-500">Чтобы списать брак, выберите «Брак» и укажите отрицательное число.</p>
        </div>
      </Modal>
    </div>
  );
}

export default function AdjustmentsPage() {
  return <Suspense fallback={<Spinner />}><AdjustmentsInner /></Suspense>;
}

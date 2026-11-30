'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime } from '@/lib/format';
import { rpc } from '@/lib/rpc';
import { useCan } from '@/lib/hooks';
import { Badge, Button, Card, DataTable, Field, Input, Modal, PageHeader, Spinner } from '@/components/ui';
import { INV_STATUS, type InventoryCheck } from './shared';

export default function InventoryPage() {
  const router = useRouter();
  const can = useCan();
  const [rows, setRows] = useState<InventoryCheck[] | null>(null);
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    createClient().from('inventory_checks')
      .select('*, starter:profiles!inventory_checks_started_by_fkey(full_name), decider:profiles!inventory_checks_decided_by_fkey(full_name)')
      .order('started_at', { ascending: false }).limit(100)
      .then(({ data }) => setRows((data as InventoryCheck[]) ?? []));
  }, []);

  const start = async () => {
    setBusy(true);
    try { const id = await rpc<string>('inventory_start', { p_warehouse_id: null, p_comment: comment || null }); router.push(`/inventory/${id}`); }
    catch (e) { alert((e as Error).message); setBusy(false); }
  };

  const active = rows?.find((r) => r.status === 'in_progress' || r.status === 'submitted');

  return (
    <div>
      <PageHeader title="Инвентаризация" subtitle="Сверка фактических остатков с учётными. Изменения остатков — только после подтверждения руководителем или администратором."
        actions={can.operate && !active && <Button onClick={() => setOpen(true)}><ClipboardCheck className="h-4 w-4" />Начать инвентаризацию</Button>} />
      <Card padded={false}>
        {rows === null ? <Spinner /> : (
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => router.push(`/inventory/${r.id}`)} empty="Инвентаризаций ещё не было"
            mobile={(r) => <div className="flex justify-between gap-2"><div><p className="font-medium">{r.number}</p><p className="text-xs text-slate-500">{fmtDateTime(r.started_at)} · {r.starter?.full_name}</p></div><Badge className={INV_STATUS[r.status][1]}>{INV_STATUS[r.status][0]}</Badge></div>}
            columns={[
              { header: '№', cell: (r) => <span className="font-medium">{r.number}</span> },
              { header: 'Начата', cell: (r) => fmtDateTime(r.started_at) },
              { header: 'Провёл', cell: (r) => r.starter?.full_name ?? '—' },
              { header: 'Статус', cell: (r) => <Badge className={INV_STATUS[r.status][1]}>{INV_STATUS[r.status][0]}</Badge> },
              { header: 'Подтвердил', cell: (r) => (r.decider ? `${r.decider.full_name}, ${fmtDateTime(r.decided_at)}` : '—') },
              { header: 'Комментарий', cell: (r) => r.comment ?? '' },
            ]} />
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Новая инвентаризация"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Отмена</Button><Button onClick={start} loading={busy}>Начать</Button></>}>
        <p className="mb-3 text-sm text-slate-600">В список попадут все активные товары. Учётный остаток фиксируется в момент ввода факта по каждой позиции, поэтому работать можно не останавливая склад.</p>
        <Field label="Комментарий"><Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Например: годовая, контейнер Ремдор" /></Field>
      </Modal>
    </div>
  );
}

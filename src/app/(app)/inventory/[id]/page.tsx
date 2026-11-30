'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Search, Check, Send, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime, fmtQty } from '@/lib/format';
import { rpc } from '@/lib/rpc';
import { fetchAll } from '@/lib/fetchAll';
import { useCan } from '@/lib/hooks';
import type { Column } from '@/lib/export';
import { Alert, Badge, Button, Card, Field, Input, Modal, PageHeader, Spinner, Textarea, cx } from '@/components/ui';
import { AttachmentGallery } from '@/components/Files';
import { ExportButtons } from '@/components/Filters';
import { INV_STATUS, type InventoryCheck } from '../shared';

interface Item {
  id: string; product_id: string; system_qty: number; counted_qty: number | null; diff: number | null;
  reason: string | null; comment: string | null; counted_at: string | null;
  product: { name_ru: string; sku: string | null; unit_code: string; name_zh: string | null } | null;
}

const REASONS = ['Недостача', 'Излишек', 'Пересортица', 'Ошибка учёта', 'Брак / порча', 'Не оформлена выдача', 'Не оформлен приход'];

const cols: Column<Item>[] = [
  { header: 'Товар', value: (r) => r.product?.name_ru, width: 44 },
  { header: 'Артикул', value: (r) => r.product?.sku, width: 12 },
  { header: 'Ед.', value: (r) => r.product?.unit_code, width: 6 },
  { header: 'Учёт', value: (r) => Number(r.system_qty), width: 9 },
  { header: 'Факт', value: (r) => (r.counted_qty === null ? 'не пересчитан' : Number(r.counted_qty)), width: 12 },
  { header: 'Разница', value: (r) => (r.diff === null ? '' : Number(r.diff)), width: 9 },
  { header: 'Причина', value: (r) => r.reason, width: 20 },
  { header: 'Комментарий', value: (r) => r.comment, width: 24 },
];

function Row({ it, editable, onSaved }: { it: Item; editable: boolean; onSaved: (i: Item) => void }) {
  const [counted, setCounted] = useState(it.counted_qty === null ? '' : String(it.counted_qty));
  const [reason, setReason] = useState(it.reason ?? '');
  const [comment, setComment] = useState(it.comment ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const diff = counted === '' ? null : Number(counted.replace(',', '.')) - Number(it.system_qty);

  const save = async (c = counted, r = reason, m = comment) => {
    const val = c.trim() === '' ? null : Number(c.replace(',', '.'));
    if (val !== null && (Number.isNaN(val) || val < 0)) { setState('error'); return; }
    if (val === it.counted_qty && (r || null) === it.reason && (m || null) === it.comment) return;
    setState('saving');
    try {
      const res = await rpc<Item>('inventory_count', { p_item_id: it.id, p_counted: val, p_reason: r || null, p_comment: m || null });
      onSaved({ ...it, ...res, product: it.product });
      setState('saved');
    } catch (e) { setState('error'); alert((e as Error).message); }
  };

  return (
    <li className={cx('grid gap-2 px-4 py-3 md:grid-cols-12 md:items-center', diff !== null && diff !== 0 && 'bg-amber-50/50')}>
      <div className="md:col-span-4">
        <p className="font-medium text-slate-900">{it.product?.name_ru}</p>
        <p className="text-xs text-slate-500">{it.product?.sku ? `арт. ${it.product.sku}` : ''}</p>
      </div>
      <div className="flex items-center gap-3 md:col-span-3">
        <div className="text-sm"><p className="text-xs text-slate-500">Учёт</p><p className="font-semibold">{fmtQty(it.system_qty)}</p></div>
        <div>
          <p className="text-xs text-slate-500">Факт, {it.product?.unit_code}</p>
          <Input value={counted} disabled={!editable} inputMode="decimal" className="w-24 py-1.5 text-center font-semibold"
            onChange={(e) => { setCounted(e.target.value); setState('idle'); }} onBlur={() => save()}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        </div>
        <div className="text-sm"><p className="text-xs text-slate-500">Разница</p>
          <p className={cx('font-semibold', diff === null ? 'text-slate-300' : diff > 0 ? 'text-emerald-600' : diff < 0 ? 'text-rose-600' : 'text-slate-500')}>
            {diff === null ? '—' : `${diff > 0 ? '+' : ''}${fmtQty(diff)}`}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 md:col-span-5">
        {diff !== null && diff !== 0 ? (
          <>
            <Input value={reason} list="inv-reasons" disabled={!editable} placeholder="Причина *" className={cx('py-1.5', !reason && 'ring-rose-400')}
              onChange={(e) => setReason(e.target.value)} onBlur={() => save()} />
            <Input value={comment} disabled={!editable} placeholder="Комментарий" className="py-1.5" onChange={(e) => setComment(e.target.value)} onBlur={() => save()} />
          </>
        ) : <span className="col-span-2 text-xs text-slate-400">{counted !== '' ? 'Совпадает' : ''}</span>}
      </div>
      <span className="text-[10px] text-slate-400 md:col-span-12 md:-mt-1">
        {state === 'saving' ? 'Сохранение…' : state === 'saved' ? '✓ сохранено' : state === 'error' ? 'Ошибка — проверьте значение' : it.counted_at ? `пересчитано ${fmtDateTime(it.counted_at)}` : ''}
      </span>
    </li>
  );
}

export default function InventoryCheckPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const [check, setCheck] = useState<InventoryCheck | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'todo' | 'diff'>('all');
  const [modal, setModal] = useState<null | 'approve' | 'return' | 'cancel'>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => {
    const s = createClient();
    s.from('inventory_checks').select('*, starter:profiles!inventory_checks_started_by_fkey(full_name), decider:profiles!inventory_checks_decided_by_fkey(full_name)')
      .eq('id', id).single().then(({ data }) => setCheck(data as InventoryCheck));
    fetchAll<Item>(() => s.from('inventory_items').select('*, product:products(name_ru,sku,unit_code,name_zh)').eq('check_id', id).order('id'))
      .then((data) => setItems(data.sort((a, b) => (a.product?.name_ru ?? '').localeCompare(b.product?.name_ru ?? '', 'ru'))));
  };
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => {
    const list = items ?? [];
    return {
      total: list.length, counted: list.filter((i) => i.counted_qty !== null).length,
      diff: list.filter((i) => i.diff !== null && Number(i.diff) !== 0).length,
      noReason: list.filter((i) => i.diff !== null && Number(i.diff) !== 0 && !i.reason).length,
    };
  }, [items]);

  const shown = (items ?? []).filter((i) => {
    const s = q.trim().toLowerCase();
    if (s && !`${i.product?.name_ru} ${i.product?.sku ?? ''} ${i.product?.name_zh ?? ''}`.toLowerCase().includes(s)) return false;
    if (filter === 'todo') return i.counted_qty === null;
    if (filter === 'diff') return i.diff !== null && Number(i.diff) !== 0;
    return true;
  });

  const act = async (kind: 'submit' | 'approve' | 'return' | 'cancel') => {
    setBusy(true);
    try {
      if (kind === 'submit') await rpc('inventory_submit', { p_check_id: id });
      if (kind === 'approve') await rpc('inventory_decide', { p_check_id: id, p_approve: true, p_comment: text || null });
      if (kind === 'return') await rpc('inventory_decide', { p_check_id: id, p_approve: false, p_comment: text });
      if (kind === 'cancel') await rpc('inventory_cancel', { p_check_id: id });
      setModal(null); setText(''); load();
    } catch (e) { alert((e as Error).message); }
    finally { setBusy(false); }
  };

  if (!check || !items) return <Spinner />;
  const editable = check.status === 'in_progress' && can.operate;

  return (
    <div className="space-y-4">
      <datalist id="inv-reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
      <PageHeader title={`Инвентаризация ${check.number}`} back="/inventory"
        subtitle={`Начата ${fmtDateTime(check.started_at)} · ${check.starter?.full_name ?? ''}${check.comment ? ' · ' + check.comment : ''}`}
        actions={<>
          <ExportButtons filename={`Инвентаризация ${check.number}`} title={`Результаты инвентаризации ${check.number}`} columns={cols}
            getRows={() => items} subtitle={INV_STATUS[check.status][0]} />
          {editable && <Button onClick={() => act('submit')} loading={busy} disabled={stats.counted === 0 || stats.noReason > 0}><Send className="h-4 w-4" />Завершить и отправить</Button>}
          {check.status === 'submitted' && can.approve && <>
            <Button variant="success" onClick={() => setModal('approve')}><Check className="h-4 w-4" />Подтвердить</Button>
            <Button variant="secondary" onClick={() => setModal('return')}>Вернуть на доработку</Button>
          </>}
          {(check.status === 'in_progress' || check.status === 'submitted') && can.operate &&
            <Button variant="ghost" onClick={() => setModal('cancel')}><X className="h-4 w-4" />Отменить</Button>}
        </>} />

      <div className="flex flex-wrap items-center gap-2">
        <Badge className={INV_STATUS[check.status][1]}>{INV_STATUS[check.status][0]}</Badge>
        {check.decision_comment && <span className="text-sm text-slate-600">Комментарий: {check.decision_comment}</span>}
        {check.adjustment_operation_id && <Link href={`/operations/${check.adjustment_operation_id}`} className="text-sm font-medium text-brand-700 hover:underline">Операция корректировки →</Link>}
      </div>
      {check.status === 'submitted' && <Alert kind="warning">Остатки изменятся только после подтверждения: по каждой позиции с разницей будет проведена корректировка.</Alert>}
      {stats.noReason > 0 && editable && <Alert kind="warning">Укажите причину расхождения ещё для {stats.noReason} поз.</Alert>}

      <div className="grid grid-cols-3 gap-2">
        {([['all', 'Всего', stats.total], ['todo', 'Не пересчитано', stats.total - stats.counted], ['diff', 'С расхождением', stats.diff]] as const).map(([k, l, n]) => (
          <button key={k} onClick={() => setFilter(k)} className={cx('rounded-lg bg-white p-3 text-left ring-1', filter === k ? 'ring-2 ring-brand-600' : 'ring-slate-200')}>
            <p className="text-xs text-slate-500">{l}</p><p className="text-xl font-semibold">{n}</p>
          </button>
        ))}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-brand-600" style={{ width: `${stats.total ? (stats.counted / stats.total) * 100 : 0}%` }} /></div>

      <Card padded={false}>
        <div className="border-b border-slate-100 p-3">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по товару" className="pl-9" />
          </div>
        </div>
        <ul className="divide-y divide-slate-100">
          {shown.map((it) => <Row key={it.id} it={it} editable={editable} onSaved={(n) => setItems((prev) => prev!.map((x) => (x.id === n.id ? n : x)))} />)}
        </ul>
        {shown.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Нет позиций</p>}
      </Card>

      <Card><AttachmentGallery link={{ inventory_check_id: check.id }} kind="photo" canUpload={editable} title="Фото по инвентаризации" /></Card>

      <Modal open={!!modal} onClose={() => setModal(null)}
        title={modal === 'approve' ? 'Подтвердить инвентаризацию' : modal === 'return' ? 'Вернуть на доработку' : 'Отменить инвентаризацию'}
        footer={<><Button variant="secondary" onClick={() => setModal(null)}>Назад</Button>
          <Button variant={modal === 'approve' ? 'success' : 'danger'} loading={busy} disabled={modal === 'return' && !text.trim()}
            onClick={() => act(modal === 'approve' ? 'approve' : modal === 'return' ? 'return' : 'cancel')}>
            {modal === 'approve' ? `Подтвердить (${stats.diff} корректировок)` : modal === 'return' ? 'Вернуть' : 'Отменить инвентаризацию'}
          </Button></>}>
        {modal === 'cancel' ? <p className="text-sm">Результаты пересчёта не будут применены. Остатки не изменятся.</p> : (
          <Field label={modal === 'approve' ? 'Комментарий (необязательно)' : 'Что нужно исправить'} required={modal === 'return'}>
            <Textarea value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        )}
      </Modal>
    </div>
  );
}

'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime, fmtQty, newRequestId } from '@/lib/format';
import { rpc, submitOperation, UncertainNetworkError, type OpResult } from '@/lib/rpc';
import { uploadAttachments } from '@/lib/storage';
import { useCan, useOnline } from '@/lib/hooks';
import type { OperationRow } from '@/lib/types';
import { Alert, Button, Card, Field, Input, PageHeader, Select, Spinner, Textarea, cx } from '@/components/ui';
import EntityPicker from '@/components/EntityPicker';
import { FilePicker } from '@/components/Files';
import { SubmitResult } from '@/components/OperationForm';

interface Returnable { item_id: string; product_id: string; name_ru: string; sku: string | null; unit_code: string; issued_qty: number; returned_qty: number; remaining_qty: number }
interface Choice { qty: string; condition: 'good' | 'damaged' }

function ReturnForm() {
  const params = useSearchParams();
  const can = useCan();
  const online = useOnline();
  const [requestId, setRequestId] = useState(newRequestId);
  const [companyId, setCompanyId] = useState('');
  const [issues, setIssues] = useState<OperationRow[]>([]);
  const [issueId, setIssueId] = useState(params.get('issue') ?? '');
  const [items, setItems] = useState<Returnable[] | null>(null);
  const [choice, setChoice] = useState<Record<string, Choice>>({});
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<OpResult | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // если пришли из выдачи — подставим компанию
  useEffect(() => {
    const iid = params.get('issue');
    if (iid) createClient().from('operations').select('company_id').eq('id', iid).single()
      .then(({ data }) => data && setCompanyId((data as { company_id: string }).company_id));
  }, [params]);

  useEffect(() => {
    if (!companyId) { setIssues([]); return; }
    createClient().from('v_operations').select('*').eq('type', 'issue').eq('company_id', companyId)
      .eq('status', 'posted').is('reversed_by_id', null).order('occurred_at', { ascending: false }).limit(200)
      .then(({ data }) => setIssues((data as OperationRow[]) ?? []));
  }, [companyId]);

  useEffect(() => {
    if (!issueId) { setItems(null); return; }
    setItems(null); setChoice({});
    rpc<Returnable[]>('get_returnable_items', { p_issue_id: issueId }).then(setItems).catch((e) => setError(e.message));
  }, [issueId]);

  const selected = Object.entries(choice).filter(([, c]) => Number(c.qty.replace(',', '.')) > 0);

  const submit = async () => {
    setError(null);
    if (!issueId) { setError('Выберите выдачу'); return; }
    if (!selected.length) { setError('Укажите количество хотя бы для одной позиции'); return; }
    if (!reason.trim()) { setError('Укажите причину возврата'); return; }
    for (const [id, c] of selected) {
      const it = items?.find((i) => i.item_id === id);
      if (it && Number(c.qty.replace(',', '.')) > Number(it.remaining_qty)) { setError(`«${it.name_ru}»: можно вернуть не больше ${fmtQty(it.remaining_qty)}`); return; }
    }
    setBusy(true);
    try {
      const res = await submitOperation('post_return', {
        client_request_id: requestId, issue_operation_id: issueId, reason, comment,
        items: selected.map(([id, c]) => ({ source_item_id: id, quantity: c.qty.replace(',', '.'), condition: c.condition })),
      });
      setUncertain(false);
      if (photos.length && !res.duplicate) await uploadAttachments(photos, { operation_id: res.id }, 'photo');
      setResult(res);
    } catch (e) {
      if (e instanceof UncertainNetworkError) setUncertain(true); else setError((e as Error).message);
    } finally { setBusy(false); }
  };

  const reset = () => {
    setRequestId(newRequestId()); setIssueId(''); setItems(null); setChoice({}); setReason(''); setComment('');
    setPhotos([]); setResult(null); setUncertain(false); setError(null);
  };

  if (!can.operate) return <Alert>Оформлять возвраты могут складчик и администратор.</Alert>;
  if (result) return <div className="mx-auto max-w-xl"><SubmitResult result={result} uncertain={false} error={null} onRetry={submit} onNew={reset} /></div>;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Возврат товара" subtitle="Возврат от компании по ранее оформленной выдаче" back="/returns" />
      <Card title="1. Компания и выдача">
        <div className="grid gap-4">
          <Field label="Компания" required><EntityPicker table="companies" value={companyId} onChange={(id) => { setCompanyId(id); setIssueId(''); }} allowCreate={false} /></Field>
          {companyId && (
            <Field label="Первоначальная выдача" required>
              <Select value={issueId} onChange={(e) => setIssueId(e.target.value)}>
                <option value="">— выберите выдачу —</option>
                {issues.map((o) => <option key={o.id} value={o.id}>{o.number} от {fmtDateTime(o.occurred_at)} · {o.items_count} поз. · {o.recipient_name ?? ''}</option>)}
              </Select>
              {issues.length === 0 && <p className="mt-1 text-xs text-slate-500">У компании нет выдач.</p>}
            </Field>
          )}
        </div>
      </Card>

      {issueId && (
        <Card title="2. Возвращаемые товары">
          {items === null ? <Spinner /> : (
            <ul className="divide-y divide-slate-100">
              {items.map((it) => {
                const c = choice[it.item_id] ?? { qty: '', condition: 'good' as const };
                const set = (patch: Partial<Choice>) => setChoice({ ...choice, [it.item_id]: { ...c, ...patch } });
                const disabled = Number(it.remaining_qty) <= 0;
                return (
                  <li key={it.item_id} className={cx('py-3', disabled && 'opacity-50')}>
                    <p className="font-medium">{it.name_ru}</p>
                    <p className="text-xs text-slate-500">выдано {fmtQty(it.issued_qty)} · уже возвращено {fmtQty(it.returned_qty)} · можно вернуть <b>{fmtQty(it.remaining_qty)} {it.unit_code}</b></p>
                    {!disabled && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Input value={c.qty} onChange={(e) => set({ qty: e.target.value })} inputMode="decimal" placeholder="Кол-во" className="w-28" />
                        <Select value={c.condition} onChange={(e) => set({ condition: e.target.value as Choice['condition'] })} className="w-48">
                          <option value="good">Исправен — в остаток</option>
                          <option value="damaged">Повреждён — в брак</option>
                        </Select>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-xs text-slate-500">Повреждённый товар учитывается отдельно (брак) и не попадает в доступный остаток.</p>
        </Card>
      )}

      {issueId && (
        <Card title="3. Причина и фото">
          <div className="grid gap-4">
            <Field label="Причина возврата" required><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Не подошёл, брак, излишек…" /></Field>
            <Field label="Комментарий"><Textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} /></Field>
            <FilePicker files={photos} onChange={setPhotos} label="Фото возвращаемого товара" />
          </div>
        </Card>
      )}

      <SubmitResult result={null} uncertain={uncertain} error={error} onRetry={submit} onNew={reset} retrying={busy} />
      {issueId && !uncertain && (
        <div className="sticky bottom-20 z-10 lg:bottom-4">
          <Button size="lg" className="w-full bg-amber-600 shadow-lg hover:bg-amber-500" onClick={submit} loading={busy} disabled={!online || !selected.length}>
            Подтвердить возврат{selected.length ? ` (${selected.length} поз.)` : ''}
          </Button>
        </div>
      )}
    </div>
  );
}

export default function NewReturnPage() {
  return <Suspense fallback={<Spinner />}><ReturnForm /></Suspense>;
}

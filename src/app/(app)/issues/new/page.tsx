'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime, newRequestId } from '@/lib/format';
import { submitOperation, UncertainNetworkError, type OpResult } from '@/lib/rpc';
import { uploadAttachments } from '@/lib/storage';
import { useCan, useOnline, useProfile } from '@/lib/hooks';
import type { Company, StockRow } from '@/lib/types';
import { Alert, Button, Card, Field, Input, PageHeader, Spinner, Textarea } from '@/components/ui';
import EntityPicker from '@/components/EntityPicker';
import { FilePicker } from '@/components/Files';
import { LinesEditor, SubmitResult, validateLines, type Line } from '@/components/OperationForm';

const BASES = ['Договор', 'Счёт на оплату', 'Заявка', 'Гарантийная замена', 'Собственные нужды', 'Ремонт'];

function IssueForm() {
  const params = useSearchParams();
  const can = useCan();
  const profile = useProfile();
  const online = useOnline();
  const [requestId, setRequestId] = useState(newRequestId);
  const [company, setCompany] = useState<Company | null>(null);
  const [recipient, setRecipient] = useState('');
  const [phone, setPhone] = useState('');
  const [basis, setBasis] = useState('');
  const [invoice, setInvoice] = useState('');
  const [comment, setComment] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [photos, setPhotos] = useState<File[]>([]);
  const [docs, setDocs] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<OpResult | null>(null);
  const [uploadErr, setUploadErr] = useState<string[]>([]);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const pid = params.get('product');
    if (pid) createClient().from('v_stock').select('*').eq('id', pid).single()
      .then(({ data }) => data && setLines([{ product: data as StockRow, quantity: '1', price: '' }]));
  }, [params]);

  const submit = async () => {
    setError(null);
    if (!company) { setError('Выберите компанию-получателя'); return; }
    if (!recipient.trim()) { setError('Укажите ФИО получателя'); return; }
    const v = validateLines(lines, 'issue');
    if (v) { setError(v); return; }
    setBusy(true);
    try {
      const res = await submitOperation('post_issue', {
        client_request_id: requestId, company_id: company.id, recipient_name: recipient,
        recipient_phone: phone, basis, invoice_number: invoice, comment,
        items: lines.map((l) => ({ product_id: l.product.id, quantity: l.quantity.replace(',', '.') })),
      });
      setUncertain(false);
      const errs = [
        ...(photos.length && !res.duplicate ? await uploadAttachments(photos, { operation_id: res.id }, 'photo') : []),
        ...(docs.length && !res.duplicate ? await uploadAttachments(docs, { operation_id: res.id }, 'document') : []),
      ];
      setUploadErr(errs);
      setResult(res);
    } catch (e) {
      if (e instanceof UncertainNetworkError) setUncertain(true);
      else {
        setError((e as Error).message);
        // остатки могли измениться (другой сотрудник выдал раньше) — обновим
        const ids = lines.map((l) => l.product.id);
        const { data } = await createClient().from('v_stock').select('*').in('id', ids);
        if (data) setLines((prev) => prev.map((l) => ({ ...l, product: (data as StockRow[]).find((d) => d.id === l.product.id) ?? l.product })));
      }
    } finally { setBusy(false); }
  };

  const reset = () => {
    setRequestId(newRequestId()); setLines([]); setPhotos([]); setDocs([]); setComment(''); setInvoice('');
    setResult(null); setUncertain(false); setError(null); setUploadErr([]);
    // компания и получатель остаются — удобно для серии выдач одной компании
  };

  if (!can.operate) return <Alert>Оформлять выдачу могут складчик и администратор.</Alert>;

  if (result) return (
    <div className="mx-auto max-w-xl">
      <SubmitResult result={result} uncertain={false} error={null} onRetry={submit} onNew={reset}
        extra={<>
          <p className="text-sm text-slate-600">Получатель: {company?.name}, {recipient}</p>
          {uploadErr.length > 0 && <Alert kind="warning">Операция проведена, но часть файлов не загрузилась — добавьте их на странице операции.<br />{uploadErr.join('; ')}</Alert>}
        </>} />
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Выдача товара" subtitle={`${fmtDateTime(new Date().toISOString())} · оформляет ${profile.full_name}`} back="/issues" />
      <Card title="Получатель">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Компания-получатель" required className="sm:col-span-2">
            <EntityPicker table="companies" value={company?.id ?? ''} required
              onChange={(_, item) => { setCompany(item ?? null); if (item?.contact_person && !recipient) setRecipient(item.contact_person); if (item?.phone && !phone) setPhone(item.phone); }} />
            {company?.bin && <p className="mt-1 text-xs text-slate-500">БИН: {company.bin}</p>}
          </Field>
          <Field label="ФИО получателя" required><Input value={recipient} onChange={(e) => setRecipient(e.target.value)} /></Field>
          <Field label="Телефон получателя"><Input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" placeholder="+7" /></Field>
        </div>
      </Card>
      <LinesEditor lines={lines} onChange={setLines} mode="issue" />
      <Card title="Документ">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Основание выдачи">
            <Input value={basis} onChange={(e) => setBasis(e.target.value)} list="bases" placeholder="Договор, счёт, заявка…" />
            <datalist id="bases">{BASES.map((b) => <option key={b} value={b} />)}</datalist>
          </Field>
          <Field label="Номер накладной"><Input value={invoice} onChange={(e) => setInvoice(e.target.value)} /></Field>
          <Field label="Комментарий" className="sm:col-span-2"><Textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} /></Field>
          <FilePicker files={photos} onChange={setPhotos} label="Фото товара" />
          <FilePicker files={docs} onChange={setDocs} label="Фото документа / PDF" />
        </div>
      </Card>
      <SubmitResult result={null} uncertain={uncertain} error={error} onRetry={submit} onNew={reset} retrying={busy} />
      {!uncertain && (
        <div className="sticky bottom-20 z-10 lg:bottom-4">
          <Button size="lg" className="w-full shadow-lg" onClick={submit} loading={busy} disabled={!online || !lines.length}>
            {online ? `Провести выдачу${lines.length ? ` (${lines.length} поз.)` : ''}` : 'Нет связи — отправка недоступна'}
          </Button>
        </div>
      )}
    </div>
  );
}

export default function NewIssuePage() {
  return <Suspense fallback={<Spinner />}><IssueForm /></Suspense>;
}

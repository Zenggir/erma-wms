'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Upload, FileText, CheckCircle2, AlertTriangle } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { BUCKET } from '@/lib/storage';
import { fetchAll } from '@/lib/fetchAll';
import { humanError, rpc } from '@/lib/rpc';
import { useCan, useProfile } from '@/lib/hooks';
import { parseDocx } from '@/lib/import/docx';
import { parseCsv, parseXlsx } from '@/lib/import/sheet';
import { buildCommitRows, summarize, validateRows } from '@/lib/import/validate';
import type { ExistingProduct, ImportAction, ImportRow, ParsedFile } from '@/lib/import/types';
import type { StockRow } from '@/lib/types';
import { Alert, Badge, Button, Card, Input, Modal, PageHeader, Select, cx } from '@/components/ui';
import ProductPicker from '@/components/ProductPicker';

type Stage = 'upload' | 'preview' | 'done';
type Filter = 'all' | 'errors' | 'warnings' | 'create' | 'skip';

export default function ImportPage() {
  const can = useCan();
  const profile = useProfile();
  const [stage, setStage] = useState<Stage>('upload');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [batchId, setBatchId] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [existing, setExisting] = useState<ExistingProduct[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [mergeFor, setMergeFor] = useState<string | null>(null);
  const [result, setResult] = useState<{ created: number; merged: number; skipped: number; operation_number: string | null } | null>(null);

  const stats = useMemo(() => summarize(rows), [rows]);
  const nameById = useMemo(() => new Map(existing.map((p) => [p.id, p.name_ru])), [existing]);

  const onFile = async (file: File) => {
    setErr(null);
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!['docx', 'xlsx', 'csv'].includes(ext ?? '')) { setErr('Поддерживаются файлы DOCX, XLSX и CSV. Старый формат .doc/.xls сохраните заново как .docx/.xlsx.'); return; }
    if (file.size > 20 * 1024 * 1024) { setErr('Файл больше 20 МБ'); return; }
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();     // читаем копию — оригинал не изменяется
      const res = ext === 'docx' ? await parseDocx(buf) : ext === 'xlsx' ? await parseXlsx(buf) : await parseCsv(buf);
      const supabase = createClient();
      const ex = await fetchAll<ExistingProduct>(() => supabase.from('products').select('id,name_ru,sku').order('id'));
      const { data: wh } = await supabase.from('warehouses').select('id').eq('is_default', true).single();
      // сохраняем оригинал в хранилище для истории
      const path = `imports/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream' });
      const { data: batch, error } = await supabase.from('import_batches').insert({
        file_name: file.name, file_type: ext, source_path: up.error ? null : path,
        warehouse_id: (wh as { id: string }).id, rows_total: res.rows.length, created_by: profile.id,
        parse_warnings: [...res.warnings, ...res.skippedSections.map((s) => `Пропущен заголовок раздела ${s}`)],
      }).select('id').single();
      if (error) throw new Error(humanError(error));
      setBatchId((batch as { id: string }).id);
      setExisting(ex);
      setParsed(res);
      setRows(validateRows(res.rows, ex, true));
      setFileName(file.name);
      setStage('preview');
    } catch (e) {
      setErr((e as Error).message);
    } finally { setBusy(false); }
  };

  const update = (key: string, patch: Partial<ImportRow>) => {
    setRows((prev) => validateRows(prev.map((r) => (r.key === key ? { ...r, ...patch } : r)), existing));
  };

  const cancel = async () => {
    if (!confirm('Отменить импорт? В базу ничего не будет загружено.')) return;
    if (batchId) await rpc('import_cancel', { p_batch_id: batchId }).catch(() => undefined);
    setStage('upload'); setRows([]); setParsed(null); setBatchId(null);
  };

  const commit = async () => {
    if (!batchId) return;
    if (!confirm(`Загрузить в базу: создать ${stats.create}, объединить ${stats.merge}, пропустить ${stats.skip + stats.sum}?`)) return;
    setBusy(true); setErr(null);
    try {
      const res = await rpc<typeof result>('import_commit', { p_batch_id: batchId, p_rows: buildCommitRows(rows) });
      setResult(res); setStage('done');
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  if (!can.admin) return <Alert>Импорт каталога доступен только администратору.</Alert>;

  if (stage === 'done' && result) {
    return (
      <div className="mx-auto max-w-xl">
        <Card>
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-500" />
            <h2 className="text-lg font-semibold">Импорт завершён</h2>
            <p className="text-sm text-slate-600">Создано товаров: <b>{result.created}</b> · объединено: <b>{result.merged}</b> · пропущено: <b>{result.skipped}</b></p>
            {result.operation_number && <p className="text-sm text-slate-600">Начальные остатки проведены операцией <b>{result.operation_number}</b></p>}
            <div className="mt-2 flex gap-2"><Link href="/products" className="text-sm font-medium text-brand-700 hover:underline">Открыть каталог →</Link></div>
          </div>
        </Card>
      </div>
    );
  }

  if (stage === 'upload') {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Импорт каталога" subtitle="Загрузка существующего списка запчастей из Word, Excel или CSV" back="/products" />
        <Card>
          <label className={cx('flex cursor-pointer flex-col items-center gap-3 rounded-xl border-2 border-dashed border-slate-300 p-10 text-center hover:border-brand-400', busy && 'opacity-50')}>
            <Upload className="h-10 w-10 text-brand-600" />
            <span className="font-medium">{busy ? 'Читаю файл…' : 'Выберите файл .docx, .xlsx или .csv'}</span>
            <span className="text-xs text-slate-500">Исходный файл не изменяется. Перед загрузкой вы увидите предпросмотр и сможете всё проверить.</span>
            <input type="file" accept=".docx,.xlsx,.csv" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          </label>
          {err && <div className="mt-4"><Alert>{err}</Alert></div>}
          <ul className="mt-5 list-disc space-y-1 pl-5 text-sm text-slate-600">
            <li>Из таблиц берутся: наименование, артикул, количество, единица, категория, описание.</li>
            <li>Заголовок над таблицей в Word («Склад Канат») становится местом хранения.</li>
            <li>Записи вида «1 шт(+1?)» — берётся первое число, полная запись сохраняется в комментарий, строка помечается для проверки.</li>
            <li>Повторы и совпадения с каталогом не создаются автоматически — вы выбираете: объединить, сложить или пропустить.</li>
          </ul>
        </Card>
      </div>
    );
  }

  const shown = rows.filter((r) => filter === 'all' || (filter === 'errors' && r.errors.length) || (filter === 'warnings' && r.issues.length)
    || (filter === 'create' && r.action === 'create') || (filter === 'skip' && (r.action === 'skip' || r.action === 'sum')));

  return (
    <div className="space-y-4">
      <PageHeader title="Проверка импорта" subtitle={<span className="flex items-center gap-1"><FileText className="h-4 w-4" />{fileName}</span>}
        actions={<>
          <Button variant="secondary" onClick={cancel} disabled={busy}>Отменить импорт</Button>
          <Button onClick={commit} loading={busy} disabled={stats.errors > 0}>Загрузить в базу</Button>
        </>} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {([['all', 'Всего строк', stats.total], ['create', 'Будет создано', stats.create], ['skip', 'Пропуск / сложение', stats.skip + stats.sum],
          ['warnings', 'Проверить', stats.warnings], ['errors', 'Ошибки', stats.errors]] as [Filter, string, number][]).map(([k, label, n]) => (
          <button key={k} onClick={() => setFilter(k)} className={cx('rounded-lg bg-white p-3 text-left ring-1', filter === k ? 'ring-2 ring-brand-600' : 'ring-slate-200')}>
            <p className="text-xs text-slate-500">{label}</p>
            <p className={cx('text-xl font-semibold', k === 'errors' && n > 0 && 'text-rose-600', k === 'warnings' && n > 0 && 'text-amber-600')}>{n}</p>
          </button>
        ))}
      </div>

      {err && <Alert>{err}</Alert>}
      {stats.errors > 0 && <Alert>Исправьте строки с ошибками (фильтр «Ошибки») — до этого загрузка недоступна.</Alert>}
      {parsed && (parsed.warnings.length > 0 || parsed.skippedSections.length > 0 || parsed.skippedEmpty > 0) && (
        <Alert kind="warning">
          {parsed.skippedEmpty > 0 && <p>Пропущено пустых строк: {parsed.skippedEmpty}</p>}
          {parsed.skippedSections.map((s) => <p key={s}>Пропущен заголовок раздела {s}</p>)}
          {parsed.warnings.map((w) => <p key={w}>{w}</p>)}
        </Alert>
      )}

      <Card padded={false}>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-2 py-2 text-left">#</th><th className="px-2 py-2 text-left">Действие</th>
                <th className="px-2 py-2 text-left">Наименование</th><th className="px-2 py-2 text-left">Артикул</th>
                <th className="px-2 py-2 text-left">Кол-во</th><th className="px-2 py-2 text-left">Ед.</th>
                <th className="px-2 py-2 text-left">Место</th><th className="px-2 py-2 text-left">Проверка</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((r) => (
                <tr key={r.key} className={cx(r.errors.length ? 'bg-rose-50/60' : r.issues.length ? 'bg-amber-50/40' : '', (r.action === 'skip' || r.action === 'sum') && 'opacity-60')}>
                  <td className="px-2 py-1.5 align-top text-xs text-slate-400" title={r.source}>{r.line}</td>
                  <td className="px-2 py-1.5 align-top">
                    <Select value={r.action} className="w-36 py-1 text-xs"
                      onChange={(e) => {
                        const a = e.target.value as ImportAction;
                        if (a === 'merge' && !r.product_id) { setMergeFor(r.key); return; }
                        update(r.key, { action: a });
                      }}>
                      <option value="create">Создать</option>
                      <option value="merge">Объединить…</option>
                      {r.sum_with && <option value="sum">Сложить с повтором</option>}
                      <option value="skip">Пропустить</option>
                    </Select>
                    {r.action === 'merge' && r.product_id && (
                      <button className="mt-1 block max-w-[9rem] truncate text-left text-[11px] text-brand-700 hover:underline" onClick={() => setMergeFor(r.key)}>
                        → {nameById.get(r.product_id) ?? 'выбрать товар'}
                      </button>
                    )}
                  </td>
                  <td className="px-2 py-1.5 align-top"><Input value={r.name_ru} onChange={(e) => update(r.key, { name_ru: e.target.value })} className="min-w-[16rem] py-1 text-xs" /></td>
                  <td className="px-2 py-1.5 align-top"><Input value={r.sku} onChange={(e) => update(r.key, { sku: e.target.value })} className="w-24 py-1 text-xs" /></td>
                  <td className="px-2 py-1.5 align-top">
                    <Input value={r.quantity} onChange={(e) => update(r.key, { quantity: e.target.value })} className="w-20 py-1 text-xs" inputMode="decimal" />
                    {r.comment && <p className="mt-0.5 max-w-[8rem] text-[10px] text-slate-500" title={r.comment}>было: {r.comment}</p>}
                  </td>
                  <td className="px-2 py-1.5 align-top"><Input value={r.unit} onChange={(e) => update(r.key, { unit: e.target.value })} className="w-16 py-1 text-xs" /></td>
                  <td className="px-2 py-1.5 align-top"><Input value={r.location} onChange={(e) => update(r.key, { location: e.target.value })} className="w-32 py-1 text-xs" /></td>
                  <td className="px-2 py-1.5 align-top text-xs">
                    {r.errors.map((m) => <p key={m} className="flex gap-1 text-rose-700"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{m}</p>)}
                    {r.issues.map((m) => <p key={m} className="text-amber-700">{m.replace(/^⚑ /, '')}</p>)}
                    {!r.errors.length && !r.issues.length && <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-600/20">OK</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={!!mergeFor} onClose={() => setMergeFor(null)} title="Объединить с товаром каталога">
        <p className="mb-3 text-sm text-slate-600">Количество из файла будет добавлено к остатку выбранного товара. Новая карточка не создаётся.</p>
        <ProductPicker autoFocus onPick={(p: StockRow) => {
          if (!nameById.has(p.id)) setExisting((ex) => [...ex, { id: p.id, name_ru: p.name_ru, sku: p.sku }]);
          if (mergeFor) update(mergeFor, { action: 'merge', product_id: p.id });
          setMergeFor(null);
        }} />
      </Modal>
    </div>
  );
}

'use client';
import { useEffect, useState } from 'react';
import { Camera, FileText, ImagePlus, Trash2, X, ZoomIn, ZoomOut, Paperclip } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { checkFile, signedUrl, uploadAttachments, type AttachmentKind, type AttachmentLink } from '@/lib/storage';
import { rpc } from '@/lib/rpc';
import { fmtDateTime } from '@/lib/format';
import { useCan, useProfile } from '@/lib/hooks';
import type { Attachment } from '@/lib/types';
import { Alert, Button, cx } from './ui';

const KIND_LABEL: Record<AttachmentKind, string> = {
  product_photo: 'Фото товара', photo: 'Фото', invoice: 'Накладная', document: 'Документ',
};

/** Выбор файлов: камера телефона, галерея, PDF. Файлы загружаются после проведения операции. */
export function FilePicker({ files, onChange, label = 'Фото и документы' }:
  { files: File[]; onChange: (f: File[]) => void; label?: string }) {
  const [err, setErr] = useState<string | null>(null);
  const [previews, setPreviews] = useState<string[]>([]);

  useEffect(() => {
    const urls = files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : ''));
    setPreviews(urls);
    return () => urls.forEach((u) => u && URL.revokeObjectURL(u));
  }, [files]);

  const add = (list: FileList | null) => {
    if (!list) return;
    const ok: File[] = [];
    const bad: string[] = [];
    Array.from(list).forEach((f) => { const e = checkFile(f); if (e) bad.push(e); else ok.push(f); });
    setErr(bad.length ? bad.join('\n') : null);
    onChange([...files, ...ok]);
  };

  return (
    <div>
      <p className="mb-1 text-sm font-medium text-slate-700">{label}</p>
      <div className="flex flex-wrap gap-2">
        <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm font-medium text-brand-800 ring-1 ring-brand-200">
          <Camera className="h-4 w-4" />Камера
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        </label>
        <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-medium text-slate-700 ring-1 ring-slate-300">
          <ImagePlus className="h-4 w-4" />Галерея / PDF
          <input type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        </label>
      </div>
      {err && <p className="mt-2 whitespace-pre-line text-xs text-rose-600">{err}</p>}
      {files.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {files.map((f, i) => (
            <div key={i} className="relative h-20 w-20 overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200">
              {previews[i]
                ? <img src={previews[i]} alt="" className="h-full w-full object-cover" />
                : <div className="flex h-full flex-col items-center justify-center p-1 text-center text-[10px] text-slate-600"><FileText className="mb-1 h-6 w-6" />{f.name.slice(0, 20)}</div>}
              <button type="button" onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white" aria-label="Убрать"><X className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Галерея вложений с полноэкранным просмотром, увеличением и удалением */
export function AttachmentGallery({ link, kind, canUpload = true, refreshKey = 0, title = 'Фото и документы' }:
  { link: AttachmentLink | { operation_ids: string[] }; kind?: AttachmentKind; canUpload?: boolean; refreshKey?: number; title?: string }) {
  const can = useCan();
  const profile = useProfile();
  const [items, setItems] = useState<(Attachment & { url?: string | null })[]>([]);
  const [view, setView] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pending, setPending] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let q = createClient().from('attachments').select('*').is('deleted_at', null).order('created_at');
    if ('operation_ids' in link) {
      if (!link.operation_ids.length) { setItems([]); return; }
      q = q.in('operation_id', link.operation_ids.slice(0, 150));
    } else {
      for (const [k, v] of Object.entries(link)) if (v) q = q.eq(k, v);
    }
    q.then(async ({ data }) => {
      const list = (data as Attachment[]) ?? [];
      const withUrls = await Promise.all(list.map(async (a) => ({ ...a, url: await signedUrl(a.path) })));
      setItems(withUrls);
    });
  }, [JSON.stringify(link), refreshKey, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async () => {
    if ('operation_ids' in link) return;
    setBusy(true); setErr(null);
    const errors = await uploadAttachments(pending, link, kind ?? 'photo');
    setBusy(false);
    if (errors.length) setErr(errors.join('\n'));
    setPending([]);
    setTick((t) => t + 1);
  };

  const remove = async (a: Attachment) => {
    if (!confirm(`Удалить файл «${a.file_name}»?`)) return;
    try { await rpc('delete_attachment', { p_id: a.id }); setView(null); setTick((t) => t + 1); }
    catch (e) { alert((e as Error).message); }
  };

  const current = view !== null ? items[view] : null;
  const isImg = (a: Attachment) => a.mime_type.startsWith('image/');
  const mayDelete = (a: Attachment) => can.admin
    || (can.operate && a.uploaded_by === profile.id && Date.now() - new Date(a.created_at).getTime() < 86400000);

  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-slate-700"><Paperclip className="h-4 w-4" />{title} {items.length > 0 && `(${items.length})`}</p>
      {items.length === 0 && <p className="text-sm text-slate-400">Файлов нет</p>}
      <div className="flex flex-wrap gap-2">
        {items.map((a, i) => (
          <button key={a.id} type="button" onClick={() => { if (isImg(a)) { setView(i); setZoom(1); } else if (a.url) window.open(a.url, '_blank'); }}
            className="group relative h-24 w-24 overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200" title={a.file_name}>
            {isImg(a) && a.url
              ? <img src={a.url} alt={a.file_name} className="h-full w-full object-cover" loading="lazy" />
              : <div className="flex h-full flex-col items-center justify-center p-1 text-center text-[10px] text-slate-600"><FileText className="mb-1 h-7 w-7 text-rose-500" />{a.file_name.slice(0, 24)}</div>}
            <span className="absolute inset-x-0 bottom-0 bg-black/50 px-1 py-0.5 text-[10px] text-white">{KIND_LABEL[a.kind]}</span>
          </button>
        ))}
      </div>

      {canUpload && can.operate && !('operation_ids' in link) && (
        <div className="mt-3 space-y-2 no-print">
          <FilePicker files={pending} onChange={setPending} label="Добавить файлы" />
          {pending.length > 0 && <Button size="sm" onClick={upload} loading={busy}>Загрузить ({pending.length})</Button>}
          {err && <Alert>{err}</Alert>}
        </div>
      )}

      {current && (
        <div className="fixed inset-0 z-[60] flex flex-col bg-black/95">
          <div className="flex items-center justify-between gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
            <div className="min-w-0 text-xs">
              <p className="truncate font-medium">{current.file_name}</p>
              <p className="text-white/60">{KIND_LABEL[current.kind]} · {fmtDateTime(current.created_at)}</p>
            </div>
            <div className="flex items-center gap-1">
              <button className="rounded p-2 hover:bg-white/10" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} aria-label="Уменьшить"><ZoomOut className="h-5 w-5" /></button>
              <button className="rounded p-2 hover:bg-white/10" onClick={() => setZoom((z) => Math.min(4, z + 0.5))} aria-label="Увеличить"><ZoomIn className="h-5 w-5" /></button>
              {mayDelete(current) && <button className="rounded p-2 text-rose-300 hover:bg-white/10" onClick={() => remove(current)} aria-label="Удалить"><Trash2 className="h-5 w-5" /></button>}
              <button className="rounded p-2 hover:bg-white/10" onClick={() => setView(null)} aria-label="Закрыть"><X className="h-6 w-6" /></button>
            </div>
          </div>
          <div className="flex-1 overflow-auto" onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2.5))}>
            <div className="flex min-h-full items-center justify-center p-2">
              {current.url && <img src={current.url} alt="" style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? '100%' : 'none' }} className={cx('object-contain', zoom === 1 && 'max-h-[80vh]')} />}
            </div>
          </div>
          <div className="flex justify-center gap-4 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-white">
            <button disabled={view === 0} onClick={() => { setView((v) => (v ?? 0) - 1); setZoom(1); }} className="px-4 py-2 disabled:opacity-30">← Назад</button>
            <span className="py-2 text-sm text-white/60">{(view ?? 0) + 1} / {items.length}</span>
            <button disabled={view === items.length - 1} onClick={() => { setView((v) => (v ?? 0) + 1); setZoom(1); }} className="px-4 py-2 disabled:opacity-30">Вперёд →</button>
          </div>
        </div>
      )}
    </div>
  );
}

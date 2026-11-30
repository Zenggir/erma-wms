'use client';
import { createClient } from './supabase/client';
import { humanError } from './rpc';

export const BUCKET = 'wms-files';
export const MAX_FILE_MB = 20;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];

export type AttachmentKind = 'product_photo' | 'photo' | 'invoice' | 'document';
export interface AttachmentLink {
  operation_id?: string;
  product_id?: string;
  company_id?: string;
  inventory_check_id?: string;
}

function guessMime(file: File): string {
  if (file.type) return file.type === 'image/jpg' ? 'image/jpeg' : file.type;
  const ext = file.name.split('.').pop()?.toLowerCase();
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
            heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf' } as Record<string, string>)[ext ?? ''] ?? '';
}

export function checkFile(file: File): string | null {
  const mime = guessMime(file);
  if (!ALLOWED.includes(mime)) return `«${file.name}»: допустимы только фото (JPG, PNG, HEIC, WEBP) и PDF`;
  if (file.size > MAX_FILE_MB * 1024 * 1024) return `«${file.name}»: файл больше ${MAX_FILE_MB} МБ`;
  return null;
}

/** Уменьшение фото с телефона (до 2000 px, JPEG 85%). Если браузер не умеет — оригинал. */
export async function compressImage(file: File): Promise<File> {
  const mime = guessMime(file);
  if (!mime.startsWith('image/') || file.size < 400 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

/** Загрузка файлов в Supabase Storage + запись метаданных в таблицу attachments */
export async function uploadAttachments(files: File[], link: AttachmentLink, kind: AttachmentKind): Promise<string[]> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Требуется вход в систему');
  const errors: string[] = [];
  for (const original of files) {
    const bad = checkFile(original);
    if (bad) { errors.push(bad); continue; }
    const file = await compressImage(original);
    const mime = guessMime(file);
    const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
    const now = new Date();
    const path = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: mime, upsert: false });
    if (up.error) { errors.push(`«${original.name}»: ${humanError(up.error)}`); continue; }
    const ins = await supabase.from('attachments').insert({
      bucket: BUCKET, path, file_name: original.name, mime_type: mime, size_bytes: file.size,
      kind, uploaded_by: user.id, ...link,
    });
    if (ins.error) errors.push(`«${original.name}»: ${humanError(ins.error)}`);
  }
  return errors;
}

const urlCache = new Map<string, { url: string; exp: number }>();

export async function signedUrl(path: string): Promise<string | null> {
  const cached = urlCache.get(path);
  if (cached && cached.exp > Date.now()) return cached.url;
  const { data } = await createClient().storage.from(BUCKET).createSignedUrl(path, 3600);
  if (!data?.signedUrl) return null;
  urlCache.set(path, { url: data.signedUrl, exp: Date.now() + 55 * 60 * 1000 });
  return data.signedUrl;
}

'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { humanError } from '@/lib/rpc';
import { uploadAttachments } from '@/lib/storage';
import { useProfile } from '@/lib/hooks';
import type { RefItem, StockRow } from '@/lib/types';
import { Alert, Button, Card, Field, Input, Select, Textarea } from '@/components/ui';
import { FilePicker } from '@/components/Files';

export default function ProductForm({ initial }: { initial?: StockRow }) {
  const router = useRouter();
  const profile = useProfile();
  const [f, setF] = useState({
    sku: initial?.sku ?? '', name_ru: initial?.name_ru ?? '', name_zh: initial?.name_zh ?? '',
    name_extra: initial?.name_extra ?? '', category_id: initial?.category_id ?? '',
    equipment_type: initial?.equipment_type ?? '', unit_code: initial?.unit_code ?? 'шт',
    min_qty: String(initial?.min_qty ?? 0), location_id: initial?.location_id ?? '',
    location_note: initial?.location_note ?? '', specs: initial?.specs ?? '', description: initial?.description ?? '',
  });
  const [photos, setPhotos] = useState<File[]>([]);
  const [cats, setCats] = useState<RefItem[]>([]);
  const [eqs, setEqs] = useState<{ code: string; name: string }[]>([]);
  const [units, setUnits] = useState<{ code: string; name: string }[]>([]);
  const [locs, setLocs] = useState<RefItem[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const s = createClient();
    s.from('categories').select('id,name,is_active').eq('is_active', true).order('name').then(({ data }) => setCats((data as RefItem[]) ?? []));
    s.from('equipment_types').select('code,name').eq('is_active', true).order('sort_order').then(({ data }) => setEqs(data ?? []));
    s.from('units').select('code,name').eq('is_active', true).order('code').then(({ data }) => setUnits(data ?? []));
    s.from('storage_locations').select('id,name,is_active').eq('is_active', true).order('name').then(({ data }) => setLocs((data as RefItem[]) ?? []));
  }, []);

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const min = Number(f.min_qty.replace(',', '.'));
    if (!f.name_ru.trim()) { setErr('Укажите наименование'); return; }
    if (Number.isNaN(min) || min < 0) { setErr('Минимальный остаток должен быть числом ≥ 0'); return; }
    setSaving(true);
    const supabase = createClient();
    // проверка на дубль по названию
    if (!initial) {
      const { data: dup } = await supabase.from('products').select('id,name_ru').ilike('name_ru', f.name_ru.trim()).limit(1);
      if (dup?.length && !confirm(`Товар «${dup[0].name_ru}» уже есть в каталоге. Всё равно создать новый?`)) { setSaving(false); return; }
    }
    const payload = {
      sku: f.sku.trim() || null, name_ru: f.name_ru.trim(), name_zh: f.name_zh.trim() || null,
      name_extra: f.name_extra.trim() || null, category_id: f.category_id || null,
      equipment_type: f.equipment_type || null, unit_code: f.unit_code, min_qty: min,
      location_id: f.location_id || null, location_note: f.location_note.trim() || null,
      specs: f.specs.trim() || null, description: f.description.trim() || null,
    };
    const res = initial
      ? await supabase.from('products').update(payload).eq('id', initial.id).select('id').single()
      : await supabase.from('products').insert({ ...payload, created_by: profile.id }).select('id').single();
    if (res.error) { setSaving(false); setErr(humanError(res.error)); return; }
    const id = (res.data as { id: string }).id;
    if (photos.length) {
      const errors = await uploadAttachments(photos, { product_id: id }, 'product_photo');
      if (errors.length) alert('Товар сохранён, но часть фото не загрузилась:\n' + errors.join('\n'));
    }
    router.push(`/products/${id}`);
    router.refresh();
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {err && <Alert>{err}</Alert>}
      <Card title="Основное">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Наименование (рус.)" required className="md:col-span-2"><Input value={f.name_ru} onChange={set('name_ru')} autoFocus /></Field>
          <Field label="Наименование (кит.)"><Input value={f.name_zh} onChange={set('name_zh')} placeholder="中文名称" /></Field>
          <Field label="Дополнительное наименование"><Input value={f.name_extra} onChange={set('name_extra')} /></Field>
          <Field label="Артикул / SKU" hint="Должен быть уникальным"><Input value={f.sku} onChange={set('sku')} /></Field>
          <Field label="Категория">
            <Select value={f.category_id} onChange={set('category_id')}>
              <option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Тип оборудования">
            <Select value={f.equipment_type} onChange={set('equipment_type')}>
              <option value="">—</option>{eqs.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Ед. измерения" required>
              <Select value={f.unit_code} onChange={set('unit_code')}>
                {units.map((u) => <option key={u.code} value={u.code}>{u.code} — {u.name}</option>)}
              </Select>
            </Field>
            <Field label="Мин. остаток" hint="Для уведомлений"><Input value={f.min_qty} onChange={set('min_qty')} inputMode="decimal" /></Field>
          </div>
        </div>
      </Card>
      <Card title="Хранение и описание">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Место хранения">
            <Select value={f.location_id} onChange={set('location_id')}>
              <option value="">—</option>{locs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Стеллаж / полка"><Input value={f.location_note} onChange={set('location_note')} placeholder="Например: ряд 3, полка 2" /></Field>
          <Field label="Техническая характеристика" className="md:col-span-2"><Textarea value={f.specs} onChange={set('specs')} /></Field>
          <Field label="Описание" className="md:col-span-2"><Textarea value={f.description} onChange={set('description')} /></Field>
          {!initial && <div className="md:col-span-2"><FilePicker files={photos} onChange={setPhotos} label="Фотографии товара" /></div>}
        </div>
      </Card>
      {!initial && <Alert kind="info">Остаток нового товара — 0. Количество добавляется операцией «Приход».</Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => router.back()}>Отмена</Button>
        <Button type="submit" loading={saving}>Сохранить</Button>
      </div>
    </form>
  );
}

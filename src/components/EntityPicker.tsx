'use client';
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { humanError } from '@/lib/rpc';
import { useProfile } from '@/lib/hooks';
import type { Company } from '@/lib/types';
import { Alert, Button, Field, Input, Modal, Select, Textarea } from './ui';

type Table = 'companies' | 'suppliers';

/** Выбор компании/поставщика из справочника + добавление новой записи прямо из формы */
export default function EntityPicker({ table, value, onChange, required, allowCreate = true }:
  { table: Table; value: string; onChange: (id: string, item?: Company) => void; required?: boolean; allowCreate?: boolean }) {
  const [items, setItems] = useState<Company[]>([]);
  const [open, setOpen] = useState(false);
  const profile = useProfile();
  const canCreate = allowCreate && profile.role !== 'manager';

  const load = async () => {
    const { data } = await createClient().from(table).select('*').eq('is_active', true).order('name').limit(1000);
    setItems((data as Company[]) ?? []);
  };
  useEffect(() => { load(); }, [table]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex gap-2">
      <Select value={value} required={required} onChange={(e) => onChange(e.target.value, items.find((i) => i.id === e.target.value))} className="flex-1">
        <option value="">{table === 'companies' ? '— выберите компанию —' : '— выберите поставщика —'}</option>
        {items.map((i) => <option key={i.id} value={i.id}>{i.name}{i.bin ? ` (БИН ${i.bin})` : ''}</option>)}
      </Select>
      {canCreate && (
        <Button type="button" variant="secondary" onClick={() => setOpen(true)} title="Добавить"><Plus className="h-4 w-4" /></Button>
      )}
      <EntityForm table={table} open={open} onClose={() => setOpen(false)}
        onSaved={async (item) => { await load(); onChange(item.id, item); setOpen(false); }} />
    </div>
  );
}

export function EntityForm({ table, open, onClose, onSaved, initial }:
  { table: Table; open: boolean; onClose: () => void; onSaved: (c: Company) => void; initial?: Company | null }) {
  const profile = useProfile();
  const empty = { name: '', bin: '', contact_person: '', phone: '', address: '', comment: '' };
  const [f, setF] = useState(empty);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setErr(null);
      setF(initial ? {
        name: initial.name, bin: initial.bin ?? '', contact_person: initial.contact_person ?? '',
        phone: initial.phone ?? '', address: initial.address ?? '', comment: initial.comment ?? '',
      } : empty);
    }
  }, [open, initial]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setErr(null);
    if (!f.name.trim()) { setErr('Укажите название'); return; }
    if (f.bin && !/^\d{12}$/.test(f.bin.trim())) { setErr('БИН должен состоять из 12 цифр'); return; }
    setSaving(true);
    const payload = {
      name: f.name.trim(), bin: f.bin.trim() || null, contact_person: f.contact_person.trim() || null,
      phone: f.phone.trim() || null, address: f.address.trim() || null, comment: f.comment.trim() || null,
    };
    const supabase = createClient();
    const res = initial
      ? await supabase.from(table).update(payload).eq('id', initial.id).select().single()
      : await supabase.from(table).insert({ ...payload, created_by: profile.id }).select().single();
    setSaving(false);
    if (res.error) { setErr(humanError(res.error)); return; }
    onSaved(res.data as Company);
  };

  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const title = table === 'companies' ? (initial ? 'Компания' : 'Новая компания') : (initial ? 'Поставщик' : 'Новый поставщик');

  return (
    <Modal open={open} onClose={onClose} title={title}
      footer={<><Button variant="secondary" onClick={onClose}>Отмена</Button><Button onClick={save} loading={saving}>Сохранить</Button></>}>
      <div className="space-y-3">
        {err && <Alert>{err}</Alert>}
        <Field label="Название" required><Input value={f.name} onChange={set('name')} autoFocus /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="БИН"><Input value={f.bin} onChange={set('bin')} inputMode="numeric" maxLength={12} placeholder="12 цифр" /></Field>
          <Field label="Телефон"><Input value={f.phone} onChange={set('phone')} type="tel" placeholder="+7" /></Field>
        </div>
        <Field label="Контактное лицо"><Input value={f.contact_person} onChange={set('contact_person')} /></Field>
        <Field label="Адрес"><Input value={f.address} onChange={set('address')} /></Field>
        <Field label="Комментарий"><Textarea value={f.comment} onChange={set('comment')} rows={2} /></Field>
      </div>
    </Modal>
  );
}

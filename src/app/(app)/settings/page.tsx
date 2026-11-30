'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { humanError } from '@/lib/rpc';
import { useCan } from '@/lib/hooks';
import { Alert, Button, Card, Input, PageHeader, Spinner, cx } from '@/components/ui';

type Tab = 'company' | 'categories' | 'storage_locations' | 'units' | 'equipment_types' | 'warehouses';
const TABS: [Tab, string][] = [
  ['company', 'Компания'], ['categories', 'Категории'], ['storage_locations', 'Места хранения'],
  ['units', 'Единицы измерения'], ['equipment_types', 'Типы оборудования'], ['warehouses', 'Склады'],
];

function RefEditor({ table }: { table: Exclude<Tab, 'company'> }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const keyed = table === 'units' || table === 'equipment_types';
  const pk = keyed ? 'code' : 'id';

  const load = () => {
    createClient().from(table).select('*').order(table === 'equipment_types' ? 'sort_order' : keyed ? 'code' : 'name')
      .then(({ data }) => setRows(data ?? []));
  };
  useEffect(load, [table]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    setErr(null);
    if (!name.trim() || (keyed && !code.trim())) { setErr('Заполните поля'); return; }
    const supabase = createClient();
    let payload: any = { name: name.trim() };
    if (keyed) payload.code = code.trim();
    if (table === 'storage_locations') {
      const { data } = await supabase.from('warehouses').select('id').eq('is_default', true).single();
      payload.warehouse_id = (data as any)?.id;
    }
    if (table === 'warehouses') payload = { ...payload, code: code.trim() || name.trim().slice(0, 10).toUpperCase() };
    const { error } = await supabase.from(table).insert(payload);
    if (error) setErr(humanError(error)); else { setName(''); setCode(''); load(); }
  };

  const update = async (row: any, patch: any) => {
    const { error } = await createClient().from(table).update(patch).eq(pk, row[pk]);
    if (error) alert(humanError(error)); else load();
  };

  if (!rows) return <Spinner />;
  return (
    <div className="space-y-3">
      {err && <Alert>{err}</Alert>}
      <div className="flex flex-wrap gap-2">
        {(keyed || table === 'warehouses') && <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder={table === 'units' ? 'Код (напр. «шт»)' : 'Код'} className="w-40" />}
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Название" className="flex-1" onKeyDown={(e) => e.key === 'Enter' && add()} />
        <Button onClick={add}><Plus className="h-4 w-4" />Добавить</Button>
      </div>
      <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
        {rows.map((r) => (
          <li key={r[pk]} className="flex items-center gap-3 px-3 py-2">
            {keyed && <span className="w-24 shrink-0 font-mono text-xs text-slate-500">{r.code}</span>}
            <Input defaultValue={r.name} className="flex-1 py-1.5" onBlur={(e) => e.target.value.trim() && e.target.value !== r.name && update(r, { name: e.target.value.trim() })} />
            {table === 'warehouses' && r.is_default && <span className="text-xs text-brand-700">по умолчанию</span>}
            <label className="flex shrink-0 items-center gap-1 text-xs text-slate-600">
              <input type="checkbox" checked={r.is_active} onChange={(e) => update(r, { is_active: e.target.checked })} />активно
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500">Записи не удаляются, чтобы не нарушить историю, — снимите «активно», чтобы скрыть из списков.</p>
    </div>
  );
}

function CompanySettings() {
  const [v, setV] = useState<any>(null);
  const [notif, setNotif] = useState<any>(null);
  const [ok, setOk] = useState(false);
  useEffect(() => {
    createClient().from('settings').select('*').then(({ data }) => {
      setV(data?.find((d: any) => d.key === 'company')?.value ?? {});
      setNotif(data?.find((d: any) => d.key === 'notifications')?.value ?? {});
    });
  }, []);
  const save = async () => {
    const s = createClient();
    const r1 = await s.from('settings').upsert({ key: 'company', value: v });
    const r2 = await s.from('settings').upsert({ key: 'notifications', value: notif });
    if (r1.error || r2.error) alert(humanError(r1.error ?? r2.error)); else { setOk(true); setTimeout(() => setOk(false), 2000); }
  };
  if (!v) return <Spinner />;
  return (
    <div className="max-w-lg space-y-3">
      <label className="block text-sm">Название компании<Input value={v.name ?? ''} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
      <label className="block text-sm">Город<Input value={v.city ?? ''} onChange={(e) => setV({ ...v, city: e.target.value })} /></label>
      <label className="block text-sm">Часовой пояс<Input value="Asia/Almaty (UTC+5)" disabled /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!notif?.low_stock} onChange={(e) => setNotif({ ...notif, low_stock: e.target.checked })} />Уведомления о низком остатке</label>
      <label className="flex items-center gap-2 text-sm text-slate-400"><input type="checkbox" disabled checked={!!notif?.telegram_enabled} />Telegram-уведомления (подключение — см. инструкцию)</label>
      <Button onClick={save}><Save className="h-4 w-4" />{ok ? 'Сохранено ✓' : 'Сохранить'}</Button>
    </div>
  );
}

export default function SettingsPage() {
  const can = useCan();
  const [tab, setTab] = useState<Tab>('company');
  if (!can.admin) return <Alert>Раздел доступен только администратору.</Alert>;
  return (
    <div>
      <PageHeader title="Настройки" subtitle="Справочники и параметры системы" />
      <div className="mb-4 flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
        {TABS.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('rounded-md px-3 py-1.5 text-sm', tab === k ? 'bg-white font-medium text-brand-800 shadow-sm' : 'text-slate-600')}>{l}</button>
        ))}
      </div>
      <Card>{tab === 'company' ? <CompanySettings /> : <RefEditor key={tab} table={tab} />}</Card>
    </div>
  );
}

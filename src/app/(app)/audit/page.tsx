'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime, periodRange } from '@/lib/format';
import { useCan } from '@/lib/hooks';
import type { Profile } from '@/lib/types';
import { Alert, Card, PageHeader, Pager, Select, Spinner } from '@/components/ui';
import { PeriodFilter, type PeriodValue } from '@/components/Filters';

interface Log { id: number; at: string; user_id: string | null; action: string; entity: string; entity_id: string | null; details: unknown }
const ENTITY: Record<string, string> = {
  operation: 'Операция', products: 'Товар', companies: 'Компания', suppliers: 'Поставщик', profiles: 'Профиль', user: 'Пользователь',
  categories: 'Категория', units: 'Ед. изм.', storage_locations: 'Место хранения', attachments: 'Файл', attachment: 'Файл',
  inventory_check: 'Инвентаризация', import_batch: 'Импорт', settings: 'Настройки', warehouses: 'Склад', equipment_types: 'Тип оборудования',
};
const PAGE = 100;

export default function AuditPage() {
  const can = useCan();
  const [rows, setRows] = useState<Log[] | null>(null);
  const [users, setUsers] = useState<Profile[]>([]);
  const [user, setUser] = useState('');
  const [entity, setEntity] = useState('');
  const [period, setPeriod] = useState<PeriodValue>({ key: 'week' });
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => { createClient().from('profiles').select('id,full_name').then(({ data }) => setUsers((data as Profile[]) ?? [])); }, []);
  useEffect(() => {
    setRows(null);
    let q = createClient().from('audit_logs').select('*', { count: 'exact' });
    const { from, to } = periodRange(period.key, period.from, period.to);
    if (from) q = q.gte('at', from);
    if (to) q = q.lt('at', to);
    if (user) q = q.eq('user_id', user);
    if (entity) q = q.eq('entity', entity);
    q.order('at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1).then(({ data, count }) => { setRows((data as Log[]) ?? []); setTotal(count ?? 0); });
  }, [user, entity, period, page]);

  if (!can.seeAudit) return <Alert>Раздел доступен администратору и руководителю.</Alert>;
  const name = (id: string | null) => users.find((u) => u.id === id)?.full_name ?? (id ? id.slice(0, 8) : 'система');

  return (
    <div>
      <PageHeader title="Журнал действий" subtitle="Все важные действия пользователей. Записи журнала нельзя изменить или удалить." />
      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <PeriodFilter value={period} onChange={(p) => { setPeriod(p); setPage(0); }} />
          <Select value={user} onChange={(e) => { setUser(e.target.value); setPage(0); }} className="w-48">
            <option value="">Все пользователи</option>{users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
          </Select>
          <Select value={entity} onChange={(e) => { setEntity(e.target.value); setPage(0); }} className="w-48">
            <option value="">Все объекты</option>{Object.entries(ENTITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </div>
        {rows === null ? <Spinner /> : (
          <ul className="divide-y divide-slate-100 text-sm">
            {rows.map((r) => (
              <li key={r.id} className="px-4 py-2.5">
                <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <span><b>{name(r.user_id)}</b> · <span className="font-mono text-xs">{r.action}</span> · {ENTITY[r.entity] ?? r.entity}</span>
                  <span className="text-xs text-slate-500">{fmtDateTime(r.at)}</span>
                </button>
                {open === r.id && <pre className="mt-2 max-h-80 overflow-auto rounded bg-slate-50 p-2 text-[11px]">{JSON.stringify(r.details, null, 2)}</pre>}
              </li>
            ))}
            {rows.length === 0 && <li className="p-6 text-center text-slate-500">Записей нет</li>}
          </ul>
        )}
        <Pager page={page} pageSize={PAGE} total={total} onPage={setPage} />
      </Card>
    </div>
  );
}

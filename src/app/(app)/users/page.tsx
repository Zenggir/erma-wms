'use client';
import { useEffect, useState } from 'react';
import { UserPlus, KeyRound } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, ROLE_LABEL } from '@/lib/format';
import { useCan, useProfile } from '@/lib/hooks';
import type { Profile, Role } from '@/lib/types';
import { Alert, Badge, Button, Card, DataTable, Field, Input, Modal, PageHeader, Select, Spinner } from '@/components/ui';

async function api(method: 'POST' | 'PATCH', body: Record<string, unknown>) {
  const res = await fetch('/api/admin/users', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? 'Ошибка');
  return json;
}

export default function UsersPage() {
  const can = useCan();
  const me = useProfile();
  const [rows, setRows] = useState<Profile[] | null>(null);
  const [edit, setEdit] = useState<Profile | 'new' | null>(null);
  const [f, setF] = useState({ full_name: '', login: '', password: '', role: 'storekeeper' as Role, phone: '', is_active: true });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => { createClient().from('profiles').select('*').order('created_at').then(({ data }) => setRows((data as Profile[]) ?? [])); };
  useEffect(load, []);

  const openEdit = (p: Profile | 'new') => {
    setErr(null);
    setF(p === 'new' ? { full_name: '', login: '', password: '', role: 'storekeeper', phone: '', is_active: true }
      : { full_name: p.full_name, login: p.login ?? '', password: '', role: p.role, phone: p.phone ?? '', is_active: p.is_active });
    setEdit(p);
  };

  const save = async () => {
    setErr(null); setBusy(true);
    try {
      if (edit === 'new') await api('POST', f);
      else if (edit) await api('PATCH', { id: edit.id, full_name: f.full_name, role: f.role, phone: f.phone, is_active: f.is_active, ...(f.password ? { password: f.password } : {}) });
      setEdit(null); load();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  if (!can.admin) return <Alert>Раздел доступен только администратору.</Alert>;

  return (
    <div>
      <PageHeader title="Пользователи" subtitle="Учётные записи и роли. Пароли хранятся в Supabase Auth в зашифрованном виде."
        actions={<Button onClick={() => openEdit('new')}><UserPlus className="h-4 w-4" />Добавить пользователя</Button>} />
      <Card padded={false}>
        {rows === null ? <Spinner /> : (
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={openEdit}
            mobile={(u) => <div className="flex justify-between"><div><p className="font-medium">{u.full_name}</p><p className="text-xs text-slate-500">{u.login} · {ROLE_LABEL[u.role]}</p></div>{!u.is_active && <Badge>Отключён</Badge>}</div>}
            columns={[
              { header: 'ФИО', cell: (u) => <span className="font-medium">{u.full_name}{u.id === me.id && <span className="ml-2 text-xs text-slate-400">(вы)</span>}</span> },
              { header: 'Логин', cell: (u) => <span className="font-mono text-xs">{u.login}</span> },
              { header: 'Роль', cell: (u) => ROLE_LABEL[u.role] },
              { header: 'Телефон', cell: (u) => u.phone ?? '—' },
              { header: 'Создан', cell: (u) => fmtDate(u.created_at) },
              { header: 'Статус', cell: (u) => (u.is_active ? <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-600/20">Активен</Badge> : <Badge>Отключён</Badge>) },
            ]} />
        )}
      </Card>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'Новый пользователь' : 'Пользователь'}
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Отмена</Button><Button onClick={save} loading={busy}>Сохранить</Button></>}>
        <div className="space-y-3">
          {err && <Alert>{err}</Alert>}
          <Field label="ФИО" required><Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
          <Field label="Логин" required hint={edit === 'new' ? 'Латиница, например: sklad, boss' : 'Логин не меняется'}>
            <Input value={f.login} disabled={edit !== 'new'} autoCapitalize="none" onChange={(e) => setF({ ...f, login: e.target.value.toLowerCase() })} />
          </Field>
          <Field label={edit === 'new' ? 'Пароль' : 'Новый пароль'} required={edit === 'new'} hint="Не короче 8 символов">
            <div className="flex gap-2">
              <Input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} type="text" autoComplete="new-password" placeholder={edit === 'new' ? '' : 'Оставьте пустым, чтобы не менять'} />
              <Button type="button" variant="secondary" title="Сгенерировать" onClick={() => setF({ ...f, password: Array.from(crypto.getRandomValues(new Uint8Array(10))).map((b) => 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 54]).join('') })}><KeyRound className="h-4 w-4" /></Button>
            </div>
          </Field>
          <Field label="Роль" required>
            <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
              <option value="storekeeper">Складчик — приход, выдача, возвраты, инвентаризация</option>
              <option value="manager">Руководитель — просмотр, отчёты, подтверждение корректировок</option>
              <option value="admin">Администратор — полный доступ</option>
            </Select>
          </Field>
          <Field label="Телефон"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} type="tel" /></Field>
          {edit !== 'new' && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />Активен (снимите, чтобы закрыть доступ)</label>
          )}
        </div>
      </Modal>
    </div>
  );
}

'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Search } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { safeSearch } from '@/lib/format';
import { useCan, useDebounced } from '@/lib/hooks';
import type { Company } from '@/lib/types';
import { Button, Card, DataTable, Input, PageHeader, Spinner } from '@/components/ui';
import { EntityForm } from '@/components/EntityPicker';

export default function CompaniesPage() {
  const router = useRouter();
  const can = useCan();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Company[] | null>(null);
  const [open, setOpen] = useState(false);
  const dq = useDebounced(q);

  const load = () => {
    let query = createClient().from('companies').select('*').order('name').limit(1000);
    const s = safeSearch(dq);
    if (s) query = query.or(`name.ilike.%${s}%,bin.ilike.%${s}%,contact_person.ilike.%${s}%,phone.ilike.%${s}%`);
    query.then(({ data }) => setRows((data as Company[]) ?? []));
  };
  useEffect(load, [dq]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <PageHeader title="Компании-получатели" subtitle="Справочник компаний, которым выдаётся товар"
        actions={can.operate && <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />Добавить компанию</Button>} />
      <Card padded={false}>
        <div className="border-b border-slate-100 p-3">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Название, БИН, контакт, телефон" className="pl-9" />
          </div>
        </div>
        {rows === null ? <Spinner /> : (
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => router.push(`/companies/${r.id}`)} empty="Компаний пока нет"
            mobile={(c) => (<div><p className="font-medium">{c.name}</p><p className="text-xs text-slate-500">{[c.bin && `БИН ${c.bin}`, c.contact_person, c.phone].filter(Boolean).join(' · ')}</p></div>)}
            columns={[
              { header: 'Название', cell: (c) => <span className="font-medium">{c.name}{!c.is_active && <span className="ml-2 text-xs text-slate-400">(неактивна)</span>}</span> },
              { header: 'БИН', cell: (c) => <span className="font-mono text-xs">{c.bin ?? '—'}</span> },
              { header: 'Контактное лицо', cell: (c) => c.contact_person ?? '—' },
              { header: 'Телефон', cell: (c) => c.phone ?? '—' },
              { header: 'Адрес', cell: (c) => <span className="text-slate-600">{c.address ?? '—'}</span> },
            ]} />
        )}
      </Card>
      <EntityForm table="companies" open={open} onClose={() => setOpen(false)} onSaved={(c) => { setOpen(false); router.push(`/companies/${c.id}`); }} />
    </div>
  );
}

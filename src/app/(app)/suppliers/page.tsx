'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Pencil } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useCan } from '@/lib/hooks';
import type { Company } from '@/lib/types';
import { Button, Card, DataTable, PageHeader, Spinner } from '@/components/ui';
import { EntityForm } from '@/components/EntityPicker';

export default function SuppliersPage() {
  const router = useRouter();
  const can = useCan();
  const [rows, setRows] = useState<Company[] | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);

  const load = () => { createClient().from('suppliers').select('*').order('name').then(({ data }) => setRows((data as Company[]) ?? [])); };
  useEffect(load, []);

  return (
    <div>
      <PageHeader title="Поставщики" subtitle="Нажмите на поставщика, чтобы увидеть все поступления от него"
        actions={can.operate && <Button onClick={() => { setEditing(null); setOpen(true); }}><Plus className="h-4 w-4" />Добавить поставщика</Button>} />
      <Card padded={false}>
        {rows === null ? <Spinner /> : (
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => router.push(`/operations?supplier=${r.id}&type=receipt`)} empty="Поставщиков пока нет"
            mobile={(c) => <div><p className="font-medium">{c.name}</p><p className="text-xs text-slate-500">{[c.bin, c.contact_person, c.phone].filter(Boolean).join(' · ')}</p></div>}
            columns={[
              { header: 'Название', cell: (c) => <span className="font-medium">{c.name}</span> },
              { header: 'БИН', cell: (c) => c.bin ?? '—' },
              { header: 'Контакт', cell: (c) => c.contact_person ?? '—' },
              { header: 'Телефон', cell: (c) => c.phone ?? '—' },
              { header: 'Комментарий', cell: (c) => <span className="text-slate-600">{c.comment ?? ''}</span> },
              { header: '', cell: (c) => can.admin && <button onClick={(e) => { e.stopPropagation(); setEditing(c); setOpen(true); }} className="text-slate-400 hover:text-brand-700" aria-label="Изменить"><Pencil className="h-4 w-4" /></button> },
            ]} />
        )}
      </Card>
      <EntityForm table="suppliers" open={open} initial={editing} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); load(); }} />
    </div>
  );
}

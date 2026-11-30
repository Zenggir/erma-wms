'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fmtDateTime } from '@/lib/format';
import { rpc } from '@/lib/rpc';
import { Button, Card, Empty, PageHeader, Spinner, cx } from '@/components/ui';

interface N { id: number; type: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null }

export default function NotificationsPage() {
  const [rows, setRows] = useState<N[] | null>(null);
  const load = () => { createClient().from('notifications').select('*').order('created_at', { ascending: false }).limit(200).then(({ data }) => setRows((data as N[]) ?? [])); };
  useEffect(load, []);
  const readAll = async () => { await rpc('mark_notifications_read', { p_ids: null }); load(); };
  const read = (id: number) => rpc('mark_notifications_read', { p_ids: [id] }).catch(() => undefined);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Уведомления" actions={<Button variant="secondary" onClick={readAll}><CheckCheck className="h-4 w-4" />Прочитать все</Button>} />
      <Card padded={false}>
        {rows === null ? <Spinner /> : rows.length === 0 ? <Empty title="Уведомлений нет" /> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((n) => {
              const inner = (
                <div className={cx('flex gap-3 px-4 py-3', !n.read_at && 'bg-brand-50/50')}>
                  <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read_at ? 'bg-transparent' : n.type.includes('stock') ? 'bg-rose-500' : 'bg-brand-600')} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{n.title}</p>
                    {n.body && <p className="text-sm text-slate-600">{n.body}</p>}
                    <p className="mt-0.5 text-xs text-slate-400">{fmtDateTime(n.created_at)}</p>
                  </div>
                </div>
              );
              return <li key={n.id}>{n.link ? <Link href={n.link} onClick={() => read(n.id)}>{inner}</Link> : inner}</li>;
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

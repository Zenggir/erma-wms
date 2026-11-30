'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import QRCode from 'qrcode';
import { createClient } from '@/lib/supabase/client';
import type { RefItem, StockRow } from '@/lib/types';
import { Button, Card, PageHeader, Select, Spinner } from '@/components/ui';

function LabelsInner() {
  const params = useSearchParams();
  const ids = params.get('ids')?.split(',').filter(Boolean) ?? [];
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState('');
  const [cats, setCats] = useState<RefItem[]>([]);
  const [locs, setLocs] = useState<RefItem[]>([]);
  const [items, setItems] = useState<(StockRow & { qr: string })[] | null>(null);
  const [copies, setCopies] = useState(1);

  useEffect(() => {
    const s = createClient();
    s.from('categories').select('id,name,is_active').order('name').then(({ data }) => setCats((data as RefItem[]) ?? []));
    s.from('storage_locations').select('id,name,is_active').order('name').then(({ data }) => setLocs((data as RefItem[]) ?? []));
  }, []);

  useEffect(() => {
    let q = createClient().from('v_stock').select('*').eq('is_archived', false).order('name_ru').limit(500);
    if (ids.length) q = q.in('id', ids);
    else {
      if (category) q = q.eq('category_id', category);
      if (location) q = q.eq('location_id', location);
      if (!category && !location) { setItems([]); return; }
    }
    setItems(null);
    q.then(async ({ data }) => {
      const list = (data as StockRow[]) ?? [];
      const withQr = await Promise.all(list.map(async (p) => ({
        ...p, qr: await QRCode.toDataURL(`${window.location.origin}/q/${p.qr_token}`, { margin: 0, width: 200 }),
      })));
      setItems(withQr);
    });
  }, [category, location, params]); // eslint-disable-line react-hooks/exhaustive-deps

  const labels = (items ?? []).flatMap((p) => Array.from({ length: copies }, (_, i) => ({ ...p, k: `${p.id}-${i}` })));

  return (
    <div>
      <div className="no-print">
        <PageHeader title="QR-наклейки" subtitle="Печать наклеек для товаров. Сканирование открывает карточку товара." back="/products"
          actions={<Button onClick={() => window.print()} disabled={!labels.length}><Printer className="h-4 w-4" />Печать ({labels.length})</Button>} />
        {!ids.length && (
          <Card className="mb-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Категория…</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select value={location} onChange={(e) => setLocation(e.target.value)}>
                <option value="">Место хранения…</option>{locs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select value={copies} onChange={(e) => setCopies(Number(e.target.value))}>
                {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} экз. каждой</option>)}
              </Select>
            </div>
          </Card>
        )}
      </div>
      {items === null ? <Spinner /> : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 print:grid-cols-3 print:gap-1">
          {labels.map((p) => (
            <div key={p.k} className="flex break-inside-avoid items-center gap-2 rounded border border-slate-300 bg-white p-2" style={{ minHeight: '34mm' }}>
              <img src={p.qr} alt="" className="h-[26mm] w-[26mm] shrink-0" />
              <div className="min-w-0 text-[10px] leading-tight">
                <p className="line-clamp-4 font-semibold text-slate-900">{p.name_ru}</p>
                {p.sku && <p className="mt-1 font-mono">{p.sku}</p>}
                {p.location_name && <p className="text-slate-500">{p.location_name}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
      {items && !labels.length && <p className="text-sm text-slate-500 no-print">Выберите категорию или место хранения.</p>}
    </div>
  );
}

export default function LabelsPage() {
  return <Suspense fallback={<Spinner />}><LabelsInner /></Suspense>;
}

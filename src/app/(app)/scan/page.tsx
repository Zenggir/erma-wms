'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { QrCode } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Alert, Button, Card, PageHeader } from '@/components/ui';
import QrScanner from '@/components/QrScanner';

export default function ScanPage() {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const onResult = async (text: string) => {
    setOpen(false);
    const token = text.match(/\/q\/([0-9a-f-]{36})/i)?.[1];
    if (token) { router.push(`/q/${token}`); return; }
    const { data } = await createClient().from('products').select('id').ilike('sku', text.trim()).maybeSingle();
    if (data) router.push(`/products/${(data as { id: string }).id}`);
    else setMsg(`Код «${text}» не найден в каталоге`);
  };

  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Сканирование QR-кода" subtitle="Наведите камеру на наклейку товара — откроется его карточка" />
      <Card>
        <div className="flex flex-col items-center gap-4 py-6">
          <QrCode className="h-16 w-16 text-brand-700" />
          {msg && <Alert kind="warning">{msg}</Alert>}
          <Button size="lg" onClick={() => { setMsg(null); setOpen(true); }}>Открыть камеру</Button>
          <p className="text-center text-xs text-slate-500">Можно также сканировать обычной камерой iPhone — ссылка откроет карточку товара после входа.</p>
        </div>
      </Card>
      {open && <QrScanner onResult={onResult} onClose={() => setOpen(false)} />}
    </div>
  );
}

'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useCan } from '@/lib/hooks';
import type { StockRow } from '@/lib/types';
import { Alert, PageHeader, Spinner } from '@/components/ui';
import ProductForm from '../../ProductForm';

export default function EditProductPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const [p, setP] = useState<StockRow | null>(null);
  useEffect(() => {
    createClient().from('v_stock').select('*').eq('id', id).single().then(({ data }) => setP(data as StockRow));
  }, [id]);
  if (!can.admin) return <Alert>Редактировать товары может только администратор.</Alert>;
  if (!p) return <Spinner />;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Редактирование товара" subtitle={p.name_ru} back={`/products/${id}`} />
      <ProductForm initial={p} />
    </div>
  );
}

'use client';
import { useCan } from '@/lib/hooks';
import { Alert, PageHeader } from '@/components/ui';
import ProductForm from '../ProductForm';

export default function NewProductPage() {
  const can = useCan();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Новый товар" back="/products" />
      {can.admin ? <ProductForm /> : <Alert>Добавлять товары может только администратор.</Alert>}
    </div>
  );
}

'use client';
import { Suspense } from 'react';
import { PageHeader, Spinner } from '@/components/ui';
import OperationsList from '@/components/OperationsList';

export default function OperationsPage() {
  return (
    <div>
      <PageHeader title="История операций" subtitle="Все движения товаров. Проведённые операции не изменяются — ошибки исправляются сторно или возвратом." />
      <Suspense fallback={<Spinner />}><OperationsList title="История операций" /></Suspense>
    </div>
  );
}

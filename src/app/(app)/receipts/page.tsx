'use client';
import { Suspense } from 'react';
import { Plus } from 'lucide-react';
import { useCan } from '@/lib/hooks';
import { LinkButton, PageHeader, Spinner } from '@/components/ui';
import OperationsList from '@/components/OperationsList';

export default function Page() {
  const can = useCan();
  return (
    <div>
      <PageHeader title="Поступления"
        actions={can.operate && <LinkButton href="/receipts/new" variant="success"><Plus className="h-4 w-4" />Новый приход</LinkButton>} />
      <Suspense fallback={<Spinner />}><OperationsList fixedType={['receipt']} title="Поступления" /></Suspense>
    </div>
  );
}

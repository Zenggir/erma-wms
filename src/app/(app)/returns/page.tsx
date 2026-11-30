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
      <PageHeader title="Возвраты"
        actions={can.operate && <LinkButton href="/returns/new" variant="secondary"><Plus className="h-4 w-4" />Новый возврат</LinkButton>} />
      <Suspense fallback={<Spinner />}><OperationsList fixedType={['return']} title="Возвраты" /></Suspense>
    </div>
  );
}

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
      <PageHeader title="Выдачи"
        actions={can.operate && <LinkButton href="/issues/new" variant="primary"><Plus className="h-4 w-4" />Новая выдача</LinkButton>} />
      <Suspense fallback={<Spinner />}><OperationsList fixedType={['issue']} title="Выдачи" /></Suspense>
    </div>
  );
}

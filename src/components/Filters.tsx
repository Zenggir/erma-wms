'use client';
import { useState } from 'react';
import { Download, FileDown, Printer } from 'lucide-react';
import { PERIOD_LABEL, type PeriodKey } from '@/lib/format';
import { exportPdf, exportXlsx, type Column } from '@/lib/export';
import { Button, Input, cx } from './ui';

export interface PeriodValue { key: PeriodKey; from?: string; to?: string }

export function PeriodFilter({ value, onChange, keys = ['all', 'today', 'yesterday', 'week', 'month', 'custom'] }:
  { value: PeriodValue; onChange: (v: PeriodValue) => void; keys?: PeriodKey[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
        {keys.map((k) => (
          <button key={k} type="button" onClick={() => onChange({ ...value, key: k })}
            className={cx('rounded-md px-2.5 py-1 text-xs font-medium', value.key === k ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
            {PERIOD_LABEL[k]}
          </button>
        ))}
      </div>
      {value.key === 'custom' && (
        <div className="flex items-center gap-1">
          <Input type="date" value={value.from ?? ''} onChange={(e) => onChange({ ...value, from: e.target.value })} className="w-[150px] py-1.5" />
          <span className="text-slate-400">—</span>
          <Input type="date" value={value.to ?? ''} onChange={(e) => onChange({ ...value, to: e.target.value })} className="w-[150px] py-1.5" />
        </div>
      )}
    </div>
  );
}

export function ExportButtons<T>({ filename, title, subtitle, columns, getRows, print = true }:
  { filename: string; title: string; subtitle?: string; columns: Column<T>[]; getRows: () => Promise<T[]> | T[]; print?: boolean }) {
  const [busy, setBusy] = useState<'x' | 'p' | null>(null);
  const run = async (kind: 'x' | 'p') => {
    setBusy(kind);
    try {
      const rows = await getRows();
      if (kind === 'x') await exportXlsx(filename, title, columns, rows, subtitle);
      else await exportPdf(filename, title, columns, rows, subtitle);
    } catch (e) {
      alert('Не удалось сформировать файл: ' + (e as Error).message);
    } finally { setBusy(null); }
  };
  return (
    <div className="flex flex-wrap gap-2 no-print">
      <Button size="sm" variant="secondary" onClick={() => run('x')} loading={busy === 'x'}><Download className="h-4 w-4" />Excel</Button>
      <Button size="sm" variant="secondary" onClick={() => run('p')} loading={busy === 'p'}><FileDown className="h-4 w-4" />PDF</Button>
      {print && <Button size="sm" variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" />Печать</Button>}
    </div>
  );
}

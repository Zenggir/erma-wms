'use client';
import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode,
  type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import Link from 'next/link';
import { Loader2, X, Inbox } from 'lucide-react';
import { OP_COLOR, OP_LABEL, STATUS_LABEL } from '@/lib/format';
import type { OperationStatus, OperationType, StockStatus } from '@/lib/types';

export const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-800 text-white hover:bg-brand-700 shadow-sm',
  secondary: 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50',
  danger: 'bg-rose-600 text-white hover:bg-rose-500 shadow-sm',
  success: 'bg-emerald-600 text-white hover:bg-emerald-500 shadow-sm',
  ghost: 'text-slate-600 hover:bg-slate-100',
};

export function Button({ variant = 'primary', loading, className, children, size = 'md', ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:opacity-50 disabled:cursor-not-allowed',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : size === 'lg' ? 'px-5 py-3 text-base' : 'px-3.5 py-2 text-sm',
        VARIANTS[variant], className)}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function LinkButton({ href, variant = 'primary', className, children, size = 'md' }:
  { href: string; variant?: Variant; className?: string; children: ReactNode; size?: 'sm' | 'md' }) {
  return (
    <Link href={href} className={cx('inline-flex items-center justify-center gap-2 rounded-lg font-medium transition',
      size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm', VARIANTS[variant], className)}>
      {children}
    </Link>
  );
}

const fieldCls = 'block w-full rounded-lg border-0 bg-white px-3 py-2 text-[15px] md:text-sm text-slate-900 ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-brand-600 disabled:bg-slate-50 disabled:text-slate-500';

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx(fieldCls, className)} />;
}
export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} {...rest} className={cx(fieldCls, className)} />;
}
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...rest} className={cx(fieldCls, 'pr-8', className)}>{children}</select>;
}

export function Field({ label, required, hint, children, className }:
  { label: string; required?: boolean; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1 block text-sm font-medium text-slate-700">
        {label}{required && <span className="text-rose-500"> *</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Card({ title, actions, children, className, padded = true }:
  { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={cx('rounded-xl bg-white shadow-sm ring-1 ring-slate-200', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? 'p-4' : ''}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, back }:
  { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back && <Link href={back} className="mb-1 inline-block text-sm text-brand-600 hover:underline">← Назад</Link>}
        <h1 className="truncate text-xl font-semibold text-slate-900 md:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset', className ?? 'bg-slate-50 text-slate-600 ring-slate-500/20')}>{children}</span>;
}

export function OpBadge({ type }: { type: OperationType }) {
  return <Badge className={OP_COLOR[type]}>{OP_LABEL[type]}</Badge>;
}

export function StatusBadge({ status, reversed }: { status: OperationStatus; reversed?: boolean }) {
  if (reversed) return <Badge className="bg-rose-50 text-rose-700 ring-rose-600/20">Сторнирована</Badge>;
  const cls = status === 'posted' ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
    : status === 'pending' ? 'bg-amber-50 text-amber-700 ring-amber-600/20' : 'bg-slate-100 text-slate-600 ring-slate-500/20';
  return <Badge className={cls}>{STATUS_LABEL[status]}</Badge>;
}

export function StockBadge({ status }: { status: StockStatus }) {
  if (status === 'out') return <Badge className="bg-rose-50 text-rose-700 ring-rose-600/20">Нет в наличии</Badge>;
  if (status === 'low') return <Badge className="bg-amber-50 text-amber-700 ring-amber-600/20">Мало</Badge>;
  return <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-600/20">В наличии</Badge>;
}

export function Spinner({ label = 'Загрузка…' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" />{label}</div>;
}

export function Empty({ title = 'Нет данных', children }: { title?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-slate-500">
      <Inbox className="h-8 w-8 text-slate-300" />
      <p className="text-sm font-medium">{title}</p>
      {children}
    </div>
  );
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'success' | 'warning' | 'info'; children: ReactNode }) {
  const cls = {
    error: 'bg-rose-50 text-rose-800 ring-rose-200',
    success: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    warning: 'bg-amber-50 text-amber-900 ring-amber-200',
    info: 'bg-brand-50 text-brand-900 ring-brand-200',
  }[kind];
  return <div className={cx('rounded-lg px-4 py-3 text-sm ring-1', cls)}>{children}</div>;
}

export function Modal({ open, onClose, title, children, footer, wide }:
  { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className={cx('flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h3 className="text-base font-semibold">{title}</h3>
          <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" aria-label="Закрыть"><X className="h-5 w-5" /></button>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
  );
}

export function StatCard({ label, value, icon, tone = 'brand', href }:
  { label: string; value: ReactNode; icon?: ReactNode; tone?: 'brand' | 'green' | 'amber' | 'rose' | 'slate'; href?: string }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-700', green: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700', rose: 'bg-rose-50 text-rose-700', slate: 'bg-slate-100 text-slate-700',
  };
  const inner = (
    <div className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 transition hover:ring-brand-300">
      {icon && <div className={cx('rounded-lg p-2.5', tones[tone])}>{icon}</div>}
      <div className="min-w-0">
        <p className="truncate text-xs text-slate-500">{label}</p>
        <p className="text-xl font-semibold text-slate-900">{value}</p>
      </div>
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return <p className="px-4 py-3 text-xs text-slate-500">Всего: {total}</p>;
  return (
    <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
      <span className="text-xs text-slate-500">Всего: {total}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" disabled={page <= 0} onClick={() => onPage(page - 1)}>←</Button>
        <span className="text-xs">{page + 1} / {pages}</span>
        <Button size="sm" variant="secondary" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>→</Button>
      </div>
    </div>
  );
}

/** Таблица на компьютере, карточки на телефоне */
export function DataTable<T>({ rows, columns, rowKey, onRowClick, mobile, empty }: {
  rows: T[];
  columns: Array<{ header: string; cell: (r: T) => ReactNode; className?: string }>;
  rowKey: (r: T) => string;
  onRowClick?: (r: T) => void;
  mobile?: (r: T) => ReactNode;
  empty?: string;
}) {
  if (!rows.length) return <Empty title={empty ?? 'Ничего не найдено'} />;
  return (
    <>
      {mobile && (
        <ul className="divide-y divide-slate-100 md:hidden">
          {rows.map((r) => (
            <li key={rowKey(r)} onClick={() => onRowClick?.(r)} className={cx('px-4 py-3', onRowClick && 'cursor-pointer active:bg-slate-50')}>
              {mobile(r)}
            </li>
          ))}
        </ul>
      )}
      <div className={cx('overflow-x-auto', mobile && 'hidden md:block')}>
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50">
            <tr>{columns.map((c) => <th key={c.header} className={cx('whitespace-nowrap px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-500', c.className)}>{c.header}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {rows.map((r) => (
              <tr key={rowKey(r)} onClick={() => onRowClick?.(r)} className={cx(onRowClick && 'cursor-pointer hover:bg-slate-50')}>
                {columns.map((c) => <td key={c.header} className={cx('px-3 py-2.5 align-top', c.className)}>{c.cell(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

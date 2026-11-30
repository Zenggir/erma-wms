import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-5xl font-bold text-brand-800">404</p>
      <p className="text-slate-600">Страница или товар не найдены</p>
      <Link href="/" className="text-sm font-medium text-brand-700 hover:underline">На главную</Link>
    </div>
  );
}

'use client';
import { Suspense, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Package } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Alert, Button, Field, Input } from '@/components/ui';

const ERRORS: Record<string, string> = {
  no_profile: 'Для вашей учётной записи не назначена роль. Обратитесь к администратору.',
  inactive: 'Учётная запись отключена. Обратитесь к администратору.',
};

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(ERRORS[params.get('error') ?? ''] ?? null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const value = login.trim().toLowerCase();
    const email = value.includes('@') ? value : `${value}@${process.env.NEXT_PUBLIC_LOGIN_DOMAIN || 'sklad.local'}`;
    const supabase = createClient();
    if (params.get('error')) await supabase.auth.signOut();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) {
      setError(/fetch|network/i.test(error.message) ? 'Нет связи с сервером. Проверьте интернет.' : 'Неверный логин или пароль');
      return;
    }
    const next = params.get('next');
    router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
    router.refresh();
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <Field label="Логин">
        <Input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoCapitalize="none" required autoFocus />
      </Field>
      <Field label="Пароль">
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
      </Field>
      <Button type="submit" loading={loading} className="w-full" size="lg">Войти</Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-900 to-brand-700 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 rounded-xl bg-brand-800 p-3"><Package className="h-7 w-7 text-white" /></div>
          <h1 className="text-lg font-semibold">Склад запчастей</h1>
          <p className="text-sm text-slate-500">Вход в систему учёта</p>
        </div>
        <Suspense><LoginForm /></Suspense>
      </div>
    </div>
  );
}

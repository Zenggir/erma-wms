import { notFound, redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';

// Переход по QR-коду: /q/<токен> → карточка товара. Токен не раскрывает остатков.
export default async function QrRedirect({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(token)) notFound();
  const supabase = await createServerSupabase();
  const { data } = await supabase.from('products').select('id').eq('qr_token', token).maybeSingle();
  if (!data) notFound();
  redirect(`/products/${data.id}`);
}

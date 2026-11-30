import { NextResponse } from 'next/server';
import { createServerSupabase, getCurrentProfile } from '@/lib/supabase/server';

// Права проверяются и здесь, и в базе (admin_create_user / admin_update_user — только admin).
async function requireAdmin() {
  const me = await getCurrentProfile();
  if (!me || !me.is_active || me.role !== 'admin') return null;
  return me;
}

/** Создание пользователя */
export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Недостаточно прав' }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('admin_create_user', {
    p_login: String(b.login ?? ''), p_password: String(b.password ?? ''),
    p_full_name: String(b.full_name ?? ''), p_role: String(b.role ?? ''),
    p_phone: b.phone ? String(b.phone) : null,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ id: data });
}

/** Изменение роли, активности, ФИО, телефона, пароля */
export async function PATCH(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Недостаточно прав' }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  if (!b.id) return NextResponse.json({ error: 'Не указан пользователь' }, { status: 400 });
  const p: Record<string, unknown> = {};
  for (const k of ['full_name', 'phone', 'role', 'is_active']) if (b[k] !== undefined) p[k] = b[k];
  if (b.password) p.password = String(b.password);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('admin_update_user', { p_id: String(b.id), p });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Недостаточно прав' }, { status: 403 });
  const supabase = await createServerSupabase();
  const { data } = await supabase.from('profiles').select('*').order('created_at');
  return NextResponse.json(data ?? []);
}

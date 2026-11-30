-- Управление пользователями без service_role ключа: только администратор через RPC.
create extension if not exists pgcrypto with schema extensions;

create or replace function private.create_auth_user(p_login text, p_password text, p_full_name text, p_role text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_login text := lower(trim(p_login));
  v_email text;
  v_id    uuid := gen_random_uuid();
begin
  if v_login !~ '^[a-z0-9._-]{3,32}$' then
    raise exception 'Логин: 3–32 символа, латиница, цифры, точка, дефис';
  end if;
  if coalesce(trim(p_full_name), '') = '' then raise exception 'Укажите ФИО'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'Пароль не короче 8 символов'; end if;
  if p_role not in ('admin', 'manager', 'storekeeper') then raise exception 'Неверная роль'; end if;
  v_email := v_login || '@sklad.local';
  if exists (select 1 from auth.users where email = v_email) then
    raise exception 'Пользователь с таким логином уже есть';
  end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    crypt(p_password, gen_salt('bf')), now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', p_role),
    jsonb_build_object('full_name', trim(p_full_name), 'login', v_login),
    now(), now(), '', '', '', '', '', '');

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
    'email', now(), now(), now());
  return v_id;
end $$;
revoke all on function private.create_auth_user(text, text, text, text) from public;

-- Первый администратор (из SQL-редактора):
--   select private.create_auth_user('admin', 'пароль', 'ФИО', 'admin');

create or replace function public.admin_create_user(
  p_login text, p_password text, p_full_name text, p_role text, p_phone text default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_actor uuid := private.require_role(array['admin']);
  v_id    uuid;
begin
  v_id := private.create_auth_user(p_login, p_password, p_full_name, p_role);
  if nullif(trim(p_phone), '') is not null then
    update profiles set phone = trim(p_phone) where id = v_id;
  end if;
  insert into audit_logs (user_id, action, entity, entity_id, details)
  values (v_actor, 'user.create', 'user', v_id::text,
          jsonb_build_object('login', lower(trim(p_login)), 'role', p_role, 'full_name', trim(p_full_name)));
  return v_id;
end $$;

create or replace function public.admin_update_user(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_actor uuid := private.require_role(array['admin']);
begin
  if not exists (select 1 from profiles where id = p_id) then raise exception 'Пользователь не найден'; end if;
  if p ? 'role' and p->>'role' not in ('admin', 'manager', 'storekeeper') then raise exception 'Неверная роль'; end if;
  if p ? 'is_active' and p_id = v_actor and not (p->>'is_active')::boolean then
    raise exception 'Нельзя отключить самого себя';
  end if;
  if p ? 'password' and length(coalesce(p->>'password', '')) < 8 then
    raise exception 'Пароль не короче 8 символов';
  end if;

  update profiles set
    full_name = case when p ? 'full_name' then coalesce(nullif(trim(p->>'full_name'), ''), full_name) else full_name end,
    phone     = case when p ? 'phone' then nullif(trim(p->>'phone'), '') else phone end,
    role      = case when p ? 'role' then p->>'role' else role end,
    is_active = case when p ? 'is_active' then (p->>'is_active')::boolean else is_active end
  where id = p_id;

  update auth.users set
    encrypted_password = case when p ? 'password' then crypt(p->>'password', gen_salt('bf')) else encrypted_password end,
    raw_app_meta_data  = case when p ? 'role' then coalesce(raw_app_meta_data, '{}') || jsonb_build_object('role', p->>'role') else raw_app_meta_data end,
    banned_until       = case when p ? 'is_active' then
                           case when (p->>'is_active')::boolean then null else now() + interval '100 years' end
                         else banned_until end,
    updated_at = now()
  where id = p_id;

  -- отключённый пользователь теряет активные сессии
  if p ? 'is_active' and not (p->>'is_active')::boolean then
    delete from auth.sessions where user_id = p_id;
  end if;

  insert into audit_logs (user_id, action, entity, entity_id, details)
  values (v_actor, 'user.update', 'user', p_id::text, (p - 'password') || jsonb_build_object('password_changed', p ? 'password'));
end $$;

revoke all on function public.admin_create_user(text, text, text, text, text) from public, anon;
revoke all on function public.admin_update_user(uuid, jsonb) from public, anon;
grant execute on function public.admin_create_user(text, text, text, text, text) to authenticated;
grant execute on function public.admin_update_user(uuid, jsonb) to authenticated;

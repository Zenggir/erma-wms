#!/usr/bin/env node
// Создание пользователя (в т.ч. первого администратора) через Supabase Admin API.
// Использование:
//   node scripts/create-user.mjs --login admin --password 'Сложный_Пароль1' --name 'Иванов И.И.' --role admin
// Берёт NEXT_PUBLIC_SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY из .env.local или переменных окружения.
import { readFileSync, existsSync } from 'node:fs';

const env = { ...process.env };
for (const f of ['.env.local', '.env']) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[++i] ?? '';

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const domain = env.NEXT_PUBLIC_LOGIN_DOMAIN || 'sklad.local';
const { login, password, name, role = 'admin' } = args;

if (!url || !key) { console.error('Нет NEXT_PUBLIC_SUPABASE_URL или SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
if (!login || !password || !name) { console.error("Нужно: --login --password --name [--role admin|manager|storekeeper]"); process.exit(1); }
if (!['admin', 'manager', 'storekeeper'].includes(role)) { console.error('Роль: admin, manager или storekeeper'); process.exit(1); }
if (password.length < 8) { console.error('Пароль не короче 8 символов'); process.exit(1); }

const res = await fetch(`${url}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    email: `${login.toLowerCase()}@${domain}`, password, email_confirm: true,
    app_metadata: { role }, user_metadata: { full_name: name, login: login.toLowerCase() },
  }),
});
const body = await res.json();
if (!res.ok) { console.error('Ошибка:', body.msg || body.message || JSON.stringify(body)); process.exit(1); }
console.log(`Готово: ${name} (${role}), логин «${login}». ID: ${body.id}`);

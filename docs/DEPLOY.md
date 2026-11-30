# Запуск и публикация

## Текущая установка
- **База:** Supabase, проект `erma-wms` (Frankfurt, бесплатный тариф), миграции 1–6 применены, каталог из Word загружен (184 товара, остаток 6560).
- **Хостинг:** Netlify, проект `erma-sklad` → `https://erma-sklad.netlify.app`. Переменные окружения уже заданы.
- Ключ `service_role` **не нужен**: пользователей создаёт администратор через функции базы `admin_create_user` / `admin_update_user`.

## 1. Supabase с нуля (если понадобится новый проект)
1. https://supabase.com → **New project**, регион Frankfurt.
2. SQL Editor: по очереди выполнить файлы `supabase/migrations/` (по возрастанию имени). Файлы `supabase/tests/` **не** выполнять.
3. Первый администратор — в SQL Editor:
   `select private.create_auth_user('admin', 'НадёжныйПароль1', 'Фамилия Имя', 'admin');`
4. Остальных пользователей администратор создаёт на сайте: **Пользователи → Добавить**.

Вход — по логину (`admin`, `sklad` …), в Supabase он хранится как `логин@sklad.local`.

**Тариф.** Бесплатный проект засыпает после недели без активности (просыпается кнопкой Restore в панели) и не имеет автоматических копий — их делает `.github/workflows/backup.yml`. Pro ($25/мес) снимает оба ограничения.

## 2. Публикация на Netlify
1. Код — в приватном репозитории GitHub.
2. Netlify → проект `erma-sklad` → **Project configuration → Build & deploy → Link repository** → выбрать репозиторий. Настройки сборки берутся из `netlify.toml`.
3. Переменные окружения (уже заданы):

   | Переменная | Значение |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://wcfytwhurrroaokixezf.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public ключ проекта |
   | `NEXT_PUBLIC_LOGIN_DOMAIN` | `sklad.local` |

4. **Доступ посетителей:** Netlify → Team settings → **Visitor access** → отключить «Team login» для проектов, иначе сайт будет открываться только участникам команды Netlify.
5. Каждый `git push` в основную ветку публикует новую версию.

## 3. На iPhone

Открыть сайт в Safari → «Поделиться» → **На экран «Домой»**. Откроется как приложение, без адресной строки.

## 4. Резервные копии и проверка восстановления

- **Pro-тариф:** Supabase → Database → Backups — ежедневные копии за 7 дней, восстановление в один клик.
- **Независимая копия (рекомендуется всегда):** файл `.github/workflows/backup.yml` каждую ночь делает `pg_dump` и хранит 30 дней в GitHub.
  Добавьте секрет репозитория `SUPABASE_DB_URL` (Supabase → Connect → Session pooler → URI с паролем).
- **Проверка восстановления (раз в месяц):** скачать последний дамп из GitHub Actions → `./scripts/backup.sh restore-test файл.dump` → сравнить число товаров, операций и сумму остатков с сайтом.
- Фото и документы лежат в Supabase Storage и в дамп БД не входят. Для их копии: Storage → `wms-files` → скачать, либо `npx supabase storage cp -r ss:///wms-files ./backup-files --experimental`.

## 5. Обновление базы

Новые изменения схемы — новым файлом в `supabase/migrations/` (старые не редактировать) и `npx supabase db push`.

## 6. Telegram-уведомления (на будущее)

Уведомления уже пишутся в таблицу `notifications` (поле `telegram_sent_at` зарезервировано). Подключение:
1. Создать бота у @BotFather, получить токен; узнать `chat_id` группы.
2. Supabase → Database → Webhooks: на `INSERT` в `notifications` вызывать Edge Function, которая отправляет `title` и `body` в `https://api.telegram.org/bot<TOKEN>/sendMessage`.
3. Токен хранить в секретах Edge Function, не в базе и не во фронтенде.

## 7. Проверка тестов БД локально

Нужен PostgreSQL 15+:
```bash
PGURL="-h localhost -U postgres" npm run test:db
```

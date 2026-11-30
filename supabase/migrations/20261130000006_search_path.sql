-- Фиксированный search_path для служебных функций (рекомендация Supabase Advisor)
alter function private.protect_profile_fields() set search_path = public;
alter function private.fmt(numeric) set search_path = public;
alter function private.parse_qty(text, bigint) set search_path = public;
alter function private.op_result(uuid, text, boolean) set search_path = public;
alter function private.guard_operations() set search_path = public;
alter function private.guard_operation_items() set search_path = public;
alter function private.guard_audit() set search_path = public;
alter function private.touch_updated_at() set search_path = public;
alter function private.keep_one_admin() set search_path = public;

'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard, Package, PackagePlus, PackageMinus, Undo2, History, Building2, Truck, ClipboardCheck,
  FileSpreadsheet, Users, Settings, SlidersHorizontal, ScrollText, Bell, QrCode, LogOut, Menu, Plus, WifiOff, X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { ProfileProvider, useOnline } from '@/lib/hooks';
import { ROLE_LABEL } from '@/lib/format';
import type { Profile, Role } from '@/lib/types';
import { cx } from './ui';

interface NavItem { href: string; label: string; icon: typeof Package; roles?: Role[] }

const NAV: NavItem[] = [
  { href: '/', label: 'Главная', icon: LayoutDashboard },
  { href: '/products', label: 'Все товары', icon: Package },
  { href: '/receipts', label: 'Приход', icon: PackagePlus },
  { href: '/issues', label: 'Выдача', icon: PackageMinus },
  { href: '/returns', label: 'Возвраты', icon: Undo2 },
  { href: '/operations', label: 'История операций', icon: History },
  { href: '/companies', label: 'Компании', icon: Building2 },
  { href: '/suppliers', label: 'Поставщики', icon: Truck },
  { href: '/inventory', label: 'Инвентаризация', icon: ClipboardCheck },
  { href: '/adjustments', label: 'Корректировки', icon: SlidersHorizontal },
  { href: '/reports', label: 'Отчёты', icon: FileSpreadsheet },
  { href: '/users', label: 'Пользователи', icon: Users, roles: ['admin'] },
  { href: '/settings', label: 'Настройки', icon: Settings, roles: ['admin'] },
  { href: '/audit', label: 'Журнал действий', icon: ScrollText, roles: ['admin', 'manager'] },
];

function isActive(path: string, href: string) {
  return href === '/' ? path === '/' : path === href || path.startsWith(href + '/');
}

export default function AppShell({ profile, children }: { profile: Profile; children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const online = useOnline();
  const [drawer, setDrawer] = useState(false);
  const [quick, setQuick] = useState(false);
  const [unread, setUnread] = useState(0);
  const items = NAV.filter((n) => !n.roles || n.roles.includes(profile.role));
  const canOperate = profile.role !== 'manager';

  useEffect(() => { setDrawer(false); setQuick(false); }, [path]);

  useEffect(() => {
    const supabase = createClient();
    let stop = false;
    const load = async () => {
      const { count } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
      if (!stop) setUnread(count ?? 0);
    };
    load();
    const t = setInterval(load, 60000);
    return () => { stop = true; clearInterval(t); };
  }, [path]);

  const logout = async () => {
    await createClient().auth.signOut();
    router.replace('/login');
    router.refresh();
  };

  const NavList = () => (
    <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
      {items.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href}
          className={cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
            isActive(path, href) ? 'bg-white/10 text-white' : 'text-brand-100 hover:bg-white/5 hover:text-white')}>
          <Icon className="h-[18px] w-[18px] shrink-0" />{label}
        </Link>
      ))}
    </nav>
  );

  const UserBox = () => (
    <div className="border-t border-white/10 p-3">
      <div className="mb-2 px-2">
        <p className="truncate text-sm font-medium text-white">{profile.full_name}</p>
        <p className="text-xs text-brand-200">{ROLE_LABEL[profile.role]}</p>
      </div>
      <button onClick={logout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-brand-100 hover:bg-white/5 hover:text-white">
        <LogOut className="h-4 w-4" />Выйти
      </button>
    </div>
  );

  return (
    <ProfileProvider profile={profile}>
      <div className="min-h-screen bg-slate-50">
        {/* Боковое меню (компьютер) */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-brand-900 lg:flex">
          <div className="flex h-16 items-center gap-2 px-6">
            <div className="rounded-lg bg-white/10 p-1.5"><Package className="h-5 w-5 text-white" /></div>
            <div><p className="text-sm font-semibold text-white">Склад запчастей</p><p className="text-[11px] text-brand-200">Усть-Каменогорск</p></div>
          </div>
          <NavList />
          <UserBox />
        </aside>

        {/* Выдвижное меню (телефон/планшет) */}
        {drawer && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 bg-slate-900/50" onClick={() => setDrawer(false)} />
            <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-brand-900 pt-[env(safe-area-inset-top)]">
              <div className="flex h-14 items-center justify-between px-5">
                <p className="font-semibold text-white">Меню</p>
                <button onClick={() => setDrawer(false)} className="text-brand-100" aria-label="Закрыть"><X /></button>
              </div>
              <NavList />
              <UserBox />
            </aside>
          </div>
        )}

        <div className="lg:pl-64">
          {/* Верхняя панель */}
          <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 pt-[env(safe-area-inset-top)] backdrop-blur lg:h-16 lg:px-8">
            <button className="lg:hidden" onClick={() => setDrawer(true)} aria-label="Меню"><Menu className="h-6 w-6 text-slate-700" /></button>
            <p className="truncate text-sm font-semibold text-slate-900 lg:hidden">Склад</p>
            <div className="flex-1" />
            {!online && <span className="flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700"><WifiOff className="h-3.5 w-3.5" />Нет связи</span>}
            <Link href="/scan" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" title="Сканировать QR"><QrCode className="h-5 w-5" /></Link>
            <Link href="/notifications" className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100" title="Уведомления">
              <Bell className="h-5 w-5" />
              {unread > 0 && <span className="absolute right-1 top-1 min-w-[18px] rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{unread > 99 ? '99+' : unread}</span>}
            </Link>
          </header>

          {!online && (
            <div className="bg-rose-600 px-4 py-2 text-center text-sm text-white">
              Нет подключения к интернету. Операции не будут отправлены, пока связь не восстановится.
            </div>
          )}

          <main className="mx-auto max-w-7xl px-4 py-5 pb-28 lg:px-8 lg:py-8 lg:pb-10">{children}</main>
        </div>

        {/* Нижнее меню (телефон) */}
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
          <div className="grid grid-cols-5">
            {[
              { href: '/', label: 'Главная', icon: LayoutDashboard },
              { href: '/products', label: 'Товары', icon: Package },
            ].map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} className={cx('flex flex-col items-center gap-0.5 py-2 text-[11px]', isActive(path, href) ? 'text-brand-800' : 'text-slate-500')}>
                <Icon className="h-5 w-5" />{label}
              </Link>
            ))}
            {canOperate ? (
              <button onClick={() => setQuick(true)} className="flex flex-col items-center justify-center">
                <span className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-brand-800 text-white shadow-lg ring-4 ring-white"><Plus className="h-6 w-6" /></span>
              </button>
            ) : (
              <Link href="/reports" className={cx('flex flex-col items-center gap-0.5 py-2 text-[11px]', isActive(path, '/reports') ? 'text-brand-800' : 'text-slate-500')}>
                <FileSpreadsheet className="h-5 w-5" />Отчёты
              </Link>
            )}
            <Link href="/operations" className={cx('flex flex-col items-center gap-0.5 py-2 text-[11px]', isActive(path, '/operations') ? 'text-brand-800' : 'text-slate-500')}>
              <History className="h-5 w-5" />История
            </Link>
            <button onClick={() => setDrawer(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] text-slate-500">
              <Menu className="h-5 w-5" />Ещё
            </button>
          </div>
        </nav>

        {/* Быстрые действия */}
        {quick && (
          <div className="fixed inset-0 z-50 flex items-end bg-slate-900/40 lg:hidden" onClick={() => setQuick(false)}>
            <div className="w-full rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
              <p className="mb-3 text-center text-sm font-semibold text-slate-700">Новая операция</p>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { href: '/issues/new', label: 'Выдача', icon: PackageMinus, cls: 'bg-blue-50 text-blue-700' },
                  { href: '/receipts/new', label: 'Приход', icon: PackagePlus, cls: 'bg-emerald-50 text-emerald-700' },
                  { href: '/returns/new', label: 'Возврат', icon: Undo2, cls: 'bg-amber-50 text-amber-700' },
                  { href: '/scan', label: 'Сканировать QR', icon: QrCode, cls: 'bg-slate-100 text-slate-700' },
                ].map(({ href, label, icon: Icon, cls }) => (
                  <Link key={href} href={href} className={cx('flex flex-col items-center gap-2 rounded-xl p-4 text-sm font-medium', cls)}>
                    <Icon className="h-7 w-7" />{label}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </ProfileProvider>
  );
}

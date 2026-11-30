'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Profile, Role } from './types';

const ProfileContext = createContext<Profile | null>(null);

export function ProfileProvider({ profile, children }: { profile: Profile; children: ReactNode }) {
  return <ProfileContext.Provider value={profile}>{children}</ProfileContext.Provider>;
}

export function useProfile(): Profile {
  const p = useContext(ProfileContext);
  if (!p) throw new Error('useProfile вне ProfileProvider');
  return p;
}

export function useCan() {
  const p = useProfile();
  const is = (...roles: Role[]) => roles.includes(p.role);
  return {
    role: p.role,
    is,
    operate: is('admin', 'storekeeper'),       // приход, выдача, возврат, инвентаризация
    approve: is('admin', 'manager'),           // подтверждение корректировок и инвентаризаций
    admin: is('admin'),
    seeAudit: is('admin', 'manager'),
  };
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

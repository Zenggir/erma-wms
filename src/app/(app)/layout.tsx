import { redirect } from 'next/navigation';
import AppShell from '@/components/AppShell';
import { getCurrentProfile } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect('/login?error=no_profile');
  if (!profile.is_active) redirect('/login?error=inactive');
  return <AppShell profile={profile}>{children}</AppShell>;
}

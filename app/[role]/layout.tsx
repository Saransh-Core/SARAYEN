import { notFound } from 'next/navigation';
import { AppShell } from '../../components/shell/AppShell';
import { RoleProvider } from '../../components/shell/RoleContext';
import { isRole, ROLES } from '../../lib/personas';
import { getDataMode } from '../../lib/data/mode';
import { getLocalServerSession } from '../../lib/local-auth/http';
import { redirect } from 'next/navigation';

export function generateStaticParams() {
  return ROLES.map((role) => ({ role }));
}

export default async function RoleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ role: string }> }) {
  const { role } = await params;
  if (!isRole(role)) notFound();
  if (getDataMode() === 'postgres') {
    const session = await getLocalServerSession();
    if (!session) redirect('/sign-in');
    if (!session.memberships.some((membership) => membership.role === role)) redirect('/workspace');
  }
  return (
    <RoleProvider role={role}>
      <AppShell>{children}</AppShell>
    </RoleProvider>
  );
}

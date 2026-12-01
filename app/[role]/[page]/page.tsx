import { notFound } from 'next/navigation';
import { PageRouter } from '../../../components/pages/PageRouter';
import { isRole, ROLES } from '../../../lib/personas';
import { NAV, roleHasPage } from '../../../lib/nav';

// Only the listed role/page pairs exist; anything else is a real 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return ROLES.flatMap((role) => [...new Set([...NAV[role], ...(role === 'distributor' ? (['order-entry'] as const) : [])])].map((page) => ({ role, page })));
}

export default async function Page({ params }: { params: Promise<{ role: string; page: string }> }) {
  const { role, page } = await params;
  if (!isRole(role) || !roleHasPage(role, page)) notFound();
  return <PageRouter page={page} />;
}

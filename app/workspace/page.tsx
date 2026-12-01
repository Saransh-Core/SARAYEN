import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SignOutButton } from '../../components/auth/SignOutButton';
import { createSupabaseServerClient } from '../../lib/supabase/server';
import { getSupabaseEnv } from '../../lib/supabase/env';
import { getAuthMode } from '../../lib/auth/mode';
import { getLocalDatabaseEnv } from '../../lib/localdb/env';
import { getLocalServerSession } from '../../lib/local-auth/http';
import { getLocalPool } from '../../lib/localdb/pool';
import { withLocalUser } from '../../lib/local-auth/sessions';
import { getDataMode } from '../../lib/data/mode';

export const dynamic = 'force-dynamic';

export default async function WorkspacePage() {
  if (getAuthMode() === 'local') {
    if (!getLocalDatabaseEnv()) return <main className="auth-page"><section className="auth-panel"><h1>Local PostgreSQL is not configured.</h1><p className="auth-intro">Read <code>LOCAL_DATABASE_SETUP.md</code>, then configure the server-only database URL in <code>.env.local</code>.</p><Link className="btn btn-secondary" href="/">Return to the demo</Link></section></main>;
    const session = await getLocalServerSession();
    if (!session) redirect('/sign-in');
    const { rows: distributors } = await withLocalUser(session.user.id, (client) => client.query<{ id: string; name: string }>(
      'select id, name from public.distributors where id = any($1::uuid[])', [session.memberships.map((membership) => membership.distributor_id)],
    ), getLocalPool());
    return <main className="auth-page"><section className="auth-panel auth-workspace"><Link className="auth-brand" href="/">sutr <span>distribution OS</span></Link><p className="eyebrow">SIGNED-IN ACCOUNT · LOCAL POSTGRESQL</p><h1>Your workspace.</h1><p className="auth-intro">Authenticated as {session.user.email}. Role and tenant access below come from server-validated local database sessions.</p>
      {session.memberships.length ? <ul className="membership-list">{session.memberships.map((membership) => <li key={`${membership.distributor_id}-${membership.role}`}><strong>{distributors.find((distributor) => distributor.id === membership.distributor_id)?.name ?? 'Distributor'}</strong><span>{membership.role}{membership.retailer_id ? ' · linked retailer' : ''}</span></li>)}</ul> : <p className="auth-message">Your account has no distributor membership yet. Ask the distributor administrator to provision your role.</p>}
      <div className="auth-actions">{getDataMode() === 'postgres' && session.memberships[0] ? <Link className="btn btn-secondary" href={`/${session.memberships[0].role}/overview`}>Open PostgreSQL workspace</Link> : <Link className="btn btn-secondary" href="/">Open demo application</Link>}<SignOutButton /></div>
    </section></main>;
  }
  if (!getSupabaseEnv()) return <main className="auth-page"><section className="auth-panel"><h1>Supabase is not configured.</h1><p className="auth-intro">Read <code>SUPABASE_SETUP.md</code>, then add the project URL and anon key to <code>.env.local</code>.</p><Link className="btn btn-secondary" href="/">Return to the demo</Link></section></main>;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/sign-in');
  const { data: memberships, error } = await supabase.from('memberships').select('id, distributor_id, role, retailer_id').eq('user_id', user.id);
  const distributorIds = [...new Set((memberships ?? []).map((membership) => membership.distributor_id))];
  const { data: distributors } = distributorIds.length
    ? await supabase.from('distributors').select('id, name').in('id', distributorIds)
    : { data: [] as { id: string; name: string }[] };

  return <main className="auth-page"><section className="auth-panel auth-workspace"><Link className="auth-brand" href="/">sutr <span>distribution OS</span></Link><p className="eyebrow">SIGNED-IN ACCOUNT</p><h1>Your workspace.</h1><p className="auth-intro">Authenticated as {user.email}. Role and tenant access below come from the database membership records.</p>
    {error ? <p className="auth-message auth-error" role="alert">Membership lookup failed: {error.message}</p> : memberships?.length ? <ul className="membership-list">{memberships.map((membership) => <li key={membership.id}><strong>{distributors?.find((d) => d.id === membership.distributor_id)?.name ?? 'Distributor'}</strong><span>{membership.role}{membership.retailer_id ? ' · linked retailer' : ''}</span></li>)}</ul> : <p className="auth-message">Your account is verified, but it has no distributor membership yet. Ask a distributor administrator to provision your role.</p>}
    <div className="auth-actions"><Link className="btn btn-secondary" href="/">Open demo application</Link><SignOutButton /></div>
  </section></main>;
}

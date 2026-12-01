# Supabase setup

The app now contains an optional Supabase Auth and database foundation. It does not use Supabase until credentials are configured, and the existing role-based demo remains the default. No live project or database connection has been configured in this workspace.

## 1. Create a project

1. Create a Supabase project in the Supabase dashboard and choose a strong database password. Store the password in your password manager.
2. In **Project Settings → API** (or **Data API** in the current dashboard), copy the project URL and the public **anon/publishable** key. These two values are safe for browser configuration because every exposed table has RLS. Do not use the `service_role` or secret key.
3. Copy `.env.example` to `.env.local` in the project root and fill in:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<public-anon-or-publishable-key>
   ```

   These variables are validated when the auth/database clients are created. No credentials are required to build or run the existing demo. If only one variable is present or either value is invalid, the auth route reports a configuration error.

## 2. Apply migrations in order

### Supabase CLI (recommended)

Install the Supabase CLI from its official distribution, authenticate, link the project, then apply the committed migration files:

```sh
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push
```

Review the planned migration list before applying it to a non-disposable project. This creates the nine core tables, RLS policies, RPC functions and one starter distributor row (`slug = 'sutr-primary'`) with a database-generated UUID.
Keep Supabase's API-exposed schemas limited to the normal public/storage schemas; do not expose the migration's `private` policy-helper schema.

### Dashboard SQL Editor

Alternatively, open **SQL Editor** for the project and run each file from `supabase/migrations/` in ascending timestamp order. Run a migration only once, and keep a record of which files have been applied. The SQL Editor uses an administrative database role; never run these migrations with a client credential.

## 3. Configure email/password auth

In **Authentication → Sign In / Providers**, enable Email. Choose whether email confirmation is required for your deployment (the local `supabase/config.toml` enables confirmations). In **Authentication → URL Configuration**, set the Site URL to the deployed app origin and add these redirect URLs:

* `http://localhost:3000/auth/callback` for local development
* `https://<your-app-host>/auth/callback` for deployment

The sign-up form creates an Auth user and profile only; it does not permit a user to pick a role or tenant. Confirm the email if required, then sign in. The protected `/workspace` page and `GET /api/backend/session` use `auth.getUser()` to validate the server-side session and report memberships from PostgreSQL.

## 4. Provision the first distributor membership

Membership changes are intentionally unavailable to authenticated clients. A project owner must use the Supabase SQL Editor (trusted admin context) to assign the initial distributor account. Replace the email below with the verified account email:

```sql
insert into public.memberships (user_id, distributor_id, role)
select p.id, d.id, 'distributor'
from public.profiles p
cross join public.distributors d
where lower(p.email) = lower('owner@example.com')
  and d.slug = 'sutr-primary'
on conflict (user_id, distributor_id) do nothing;
```

Future salesman, retailer and delivery memberships also need administrator provisioning. Retailer memberships must reference a retailer in the same distributor. This workspace has no invitation or membership-management screen yet. Add product, retailer and inventory records through a separately reviewed administrative provisioning flow; the UI does not yet create them in Supabase.

## 5. Run the application

```sh
npm install
npm run dev
```

Open `http://localhost:3000/sign-up` or `/sign-in`. The public landing page also has a sign-in link. `/workspace` is protected and displays only server-validated memberships. The existing role demo pages remain available and still use `DemoProvider`; they are not protected production routes and do not read/write Supabase.

The `/api/backend/orders/confirm` endpoint is a protected server endpoint scaffold for future integration. It verifies the cookie session and membership, validates request shape, and then calls the database RPC; the RPC independently revalidates scope and role. Other business UI flows are not connected yet. There is no service-role secret in `.env.example`, and no server-side privileged client is created.

## 6. Type generation and tests

After applying migrations locally, regenerate the Supabase types if the schema changes:

```sh
npx supabase gen types typescript --local > lib/supabase/database.types.ts
```

Local database setup and database tests require Docker and the Supabase CLI:

```sh
npx supabase start
npx supabase test db
```

The Supabase pgTAP suite covers all nine RLS tables, distributor/salesman/retailer/delivery visibility, tenant boundaries, role mutation denial, reservations, cancellation, dispatch, invalid quantities, insufficient stock and retry idempotency. A separate two-session check validates oversell protection. It supports host `psql` or Docker's local database container:

```sh
SUPABASE_PSQL_DOCKER_CONTAINER=supabase_db_sutr-local \
SUPABASE_DB_URL='postgresql://postgres:postgres@127.0.0.1:5432/postgres' \
./supabase/tests/concurrency/confirm-order.sh
```

When host `psql` is installed, omit `SUPABASE_PSQL_DOCKER_CONTAINER` and use the mapped host port `54332` in `SUPABASE_DB_URL`.

Do not point test fixtures at production. `npm test`, typecheck and build do not execute database integration tests. Never claim the migrations or transactional tests work against a live project until they have been applied and run in a configured test database.

## Still requires setup

* Supabase project creation and dashboard settings.
* Project URL and public anon/publishable key in local/deployment environment.
* Migration application and a test database run.
* First administrator membership provisioned via trusted SQL Editor.
* Product/retailer/inventory admin provisioning and eventual authenticated workflow wiring.
* Production auth redirect URLs, email sender/delivery configuration, and deployment environment variables.

## Local PostgreSQL is now the hackathon default

The local backend replaces Supabase for the private laptop MVP. See [LOCAL_DATABASE_SETUP.md](LOCAL_DATABASE_SETUP.md) for native PostgreSQL installation, the `pg` adapter, local email/password sessions, migrations, role provisioning and PostgreSQL integration test commands. The `supabase/` implementation is preserved as an optional compatibility path; its nine-table database was also exercised on an isolated local Supabase container during the validation sprint, without connecting to a hosted project.

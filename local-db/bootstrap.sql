-- Run once as a local PostgreSQL administrator before applying migrations.
-- Set the sutr_app password interactively with: psql -d postgres, then \password sutr_app
do $$ begin
  create role anon nologin;
exception when duplicate_object then null;
end $$;
do $$ begin
  create role authenticated nologin;
exception when duplicate_object then null;
end $$;
do $$ begin
  create role sutr_app login;
exception when duplicate_object then null;
end $$;
do $$ declare app_role record; auth_role record; anon_role record; begin
  select rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin, rolinherit into app_role
    from pg_roles where rolname = 'sutr_app';
  if app_role.rolsuper or app_role.rolcreatedb or app_role.rolcreaterole or app_role.rolreplication
    or app_role.rolbypassrls or not app_role.rolcanlogin or not app_role.rolinherit then
    raise exception 'sutr_app must be a login role with inherited permissions and without elevated privileges';
  end if;
  select rolcanlogin, rolsuper into auth_role from pg_roles where rolname = 'authenticated';
  select rolcanlogin, rolsuper into anon_role from pg_roles where rolname = 'anon';
  if auth_role.rolcanlogin or auth_role.rolsuper or anon_role.rolcanlogin or anon_role.rolsuper then
    raise exception 'anon and authenticated must be non-login, non-superuser roles';
  end if;
end $$;
grant authenticated to sutr_app;


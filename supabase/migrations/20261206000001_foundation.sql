-- Retro Fuels, step 1: foundation.
-- Logins and roles, record stamps (who and when), and the audit log.

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated;

-- Roles from the handover, section 11.
create type public.app_role as enum ('owner', 'accounts', 'entry', 'viewer');

-- One row per login. A login with no row here, or a switched-off row, can see nothing.
create table public.user_profiles (
  user_id    uuid primary key references auth.users (id),
  name       text not null check (length(trim(name)) > 0),
  role       public.app_role not null,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- The signed-in user's role, or null when they have none or are switched off.
create function app.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.user_profiles p
  where p.user_id = auth.uid() and p.active
$$;

create function app.has_role(variadic roles public.app_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_role() = any (roles), false)
$$;

revoke all on function app.my_role() from public;
revoke all on function app.has_role(public.app_role[]) from public;
grant execute on function app.my_role() to authenticated;
grant execute on function app.has_role(public.app_role[]) to authenticated;

-- Sets created_at/by on insert and updated_at/by on every change. created_* can never be changed.
create function app.stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end
$$;

-- Audit log: every insert, update and delete on an audited table, with the row before and after.
create table public.audit_log (
  id         bigint generated always as identity primary key,
  table_name text not null,
  row_id     text not null,
  action     text not null check (action in ('insert', 'update', 'delete')),
  before     jsonb,
  after      jsonb,
  user_id    uuid,
  at         timestamptz not null default now()
);
create index audit_log_row on public.audit_log (table_name, row_id);
create index audit_log_at on public.audit_log (at);

-- Trigger argument: the name of the table's key column (default 'id').
create function app.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  key_column text := coalesce(tg_argv[0], 'id');
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_log (table_name, row_id, action, before, after, user_id)
  values (
    tg_table_name,
    r ->> key_column,
    lower(tg_op),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end,
    auth.uid()
  );
  return null;
end
$$;

revoke all on function app.stamp() from public;
revoke all on function app.audit() from public;

-- The audit log can be read by the owner only, and changed by no one through the app.
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated, service_role;
grant select on public.audit_log to authenticated;
create policy "owner reads the audit log" on public.audit_log
  for select to authenticated using (app.has_role('owner'));

-- user_profiles: stamps, audit, access.
create trigger stamp before insert or update on public.user_profiles
  for each row execute function app.stamp();
create trigger audit after insert or update or delete on public.user_profiles
  for each row execute function app.audit('user_id');

-- There must always be at least one active owner, so the system can never be locked.
create function app.keep_an_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.user_profiles where role = 'owner' and active) then
    raise exception 'There must always be at least one active owner.';
  end if;
  return null;
end
$$;
revoke all on function app.keep_an_owner() from public;

create constraint trigger keep_an_owner after update on public.user_profiles
  deferrable initially deferred
  for each row when (old.role = 'owner' and old.active)
  execute function app.keep_an_owner();

alter table public.user_profiles enable row level security;
revoke all on public.user_profiles from anon, authenticated;
grant select, insert on public.user_profiles to authenticated;
grant update (name, role, active) on public.user_profiles to authenticated;
-- No delete: a login is switched off, not removed.

create policy "users read their own profile, the owner reads all" on public.user_profiles
  for select to authenticated using (user_id = auth.uid() or app.has_role('owner'));
create policy "owner adds profiles" on public.user_profiles
  for insert to authenticated with check (app.has_role('owner'));
create policy "owner changes profiles" on public.user_profiles
  for update to authenticated using (app.has_role('owner')) with check (app.has_role('owner'));

-- For the owner's Users screen: every login, with its profile if it has one.
create function public.list_users()
returns table (
  user_id uuid,
  email text,
  name text,
  role public.app_role,
  active boolean,
  last_sign_in_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_role('owner') then
    raise exception 'Only the owner can list users.';
  end if;
  return query
    select u.id, u.email::text, p.name, p.role, p.active, u.last_sign_in_at
    from auth.users u
    left join public.user_profiles p on p.user_id = u.id
    order by p.name nulls first, u.email;
end
$$;
revoke all on function public.list_users() from public, anon;
grant execute on function public.list_users() to authenticated;

-- STEP 1. Run once in Supabase: SQL Editor > New query > paste > Run.
-- Safe to run again: it never deletes suppliers.

create table if not exists public.members (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);
create table if not exists public.suppliers (
  id text primary key,
  data jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) < 200000),
  updated_at timestamptz not null default now(),
  updated_by text
);
-- every earlier version of a changed or deleted card, for recovery
create table if not exists public.suppliers_history (
  n bigint generated always as identity primary key,
  id text not null, data jsonb not null, action text not null,
  changed_by text, changed_at timestamptz not null default now()
);

-- only people listed in "members" get in, even if someone else has a login
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.email = lower(auth.jwt() ->> 'email'))
$$;
revoke all on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated;

create or replace function public.suppliers_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then
    insert into public.suppliers_history (id, data, action, changed_by)
    values (old.id, old.data, tg_op, auth.jwt() ->> 'email');
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := now();
  new.updated_by := auth.jwt() ->> 'email';
  return new;
end $$;
revoke all on function public.suppliers_stamp() from public, anon, authenticated;
drop trigger if exists suppliers_stamp on public.suppliers;
create trigger suppliers_stamp before insert or update or delete on public.suppliers
  for each row execute function public.suppliers_stamp();

alter table public.members enable row level security;
alter table public.suppliers enable row level security;
alter table public.suppliers_history enable row level security;
revoke all on public.members, public.suppliers, public.suppliers_history from anon, authenticated;
grant select, insert, update, delete on public.suppliers to authenticated;

drop policy if exists "members only" on public.suppliers;
create policy "members only" on public.suppliers for all to authenticated
  using ((select public.is_member())) with check ((select public.is_member()));

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'suppliers')
  then alter publication supabase_realtime add table public.suppliers; end if;
end $$;

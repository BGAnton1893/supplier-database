-- Roles: admin can star/unstar and delete; members can view, add and edit.
alter table public.members add column if not exists role text not null default 'member';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'members_role_check') then
    alter table public.members add constraint members_role_check check (role in ('admin','member'));
  end if;
end $$;
update public.members set role = 'admin' where email = 'anton@butler-globe.com';

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.email = lower(auth.jwt() ->> 'email') and m.role = 'admin')
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- members: read, add, edit; only admin deletes
drop policy if exists "members only" on public.suppliers;
drop policy if exists "members read" on public.suppliers;
drop policy if exists "members add" on public.suppliers;
drop policy if exists "members edit" on public.suppliers;
drop policy if exists "admin deletes" on public.suppliers;
create policy "members read" on public.suppliers for select to authenticated using ((select public.is_member()));
create policy "members add" on public.suppliers for insert to authenticated with check ((select public.is_member()));
create policy "members edit" on public.suppliers for update to authenticated using ((select public.is_member())) with check ((select public.is_member()));
create policy "admin deletes" on public.suppliers for delete to authenticated using ((select public.is_admin()));

-- only admin changes the star; for others the old value is kept
create or replace function public.suppliers_star_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.data := new.data - 'star';
  elsif old.data ? 'star' then
    new.data := jsonb_set(new.data, '{star}', old.data -> 'star');
  else
    new.data := new.data - 'star';
  end if;
  return new;
end $$;
revoke all on function public.suppliers_star_guard() from public, anon, authenticated;
drop trigger if exists suppliers_star_guard on public.suppliers;
create trigger suppliers_star_guard before insert or update on public.suppliers
  for each row execute function public.suppliers_star_guard();

select email, role from public.members order by email;

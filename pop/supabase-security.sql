-- Secure Supabase Auth access for Pelerinages Digital.
-- Run after supabase.sql. No public read access is granted to personal records.

begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

alter table public.payments add column if not exists rev_id bigint;
create unique index if not exists idx_payments_one_reversal_per_original
  on public.payments (rev_id) where rev_id is not null;

create table if not exists public.staff_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  role text not null check (role in ('admin', 'paroisse')),
  parish_id integer,
  created_at timestamptz not null default now(),
  check ((role = 'admin' and parish_id is null) or (role = 'paroisse' and parish_id is not null))
);

alter table public.staff_profiles enable row level security;

create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_profiles
    where user_id = auth.uid()
  );
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_profiles
    where user_id = auth.uid()
      and role = 'admin'
  );
$$;

create or replace function private.can_access_parish(target_parish_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_profiles
    where user_id = auth.uid()
      and (role = 'admin' or parish_id = target_parish_id)
  );
$$;

create or replace function private.can_access_pilgrim(target_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.pilgrims
    where code = target_code
      and private.can_access_parish(parish_id)
  );
$$;

revoke all on function private.is_staff() from public, anon, authenticated;
revoke all on function private.is_admin() from public, anon, authenticated;
revoke all on function private.can_access_parish(integer) from public, anon, authenticated;
revoke all on function private.can_access_pilgrim(text) from public, anon, authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.can_access_parish(integer) to authenticated;
grant execute on function private.can_access_pilgrim(text) to authenticated;

revoke all on public.staff_profiles, public.accounts from public, anon;
revoke all on sequence public.ceb_id_seq, public.payments_id_seq, public.audit_log_id_seq from public, anon;
grant select, insert, update, delete on public.staff_profiles to authenticated;
drop policy if exists staff_profiles_select_self_or_admin on public.staff_profiles;
create policy staff_profiles_select_self_or_admin
  on public.staff_profiles for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());
drop policy if exists staff_profiles_admin_insert on public.staff_profiles;
create policy staff_profiles_admin_insert
  on public.staff_profiles for insert to authenticated
  with check (private.is_admin());
drop policy if exists staff_profiles_admin_update on public.staff_profiles;
create policy staff_profiles_admin_update
  on public.staff_profiles for update to authenticated
  using (private.is_admin()) with check (private.is_admin());
drop policy if exists staff_profiles_admin_delete on public.staff_profiles;
create policy staff_profiles_admin_delete
  on public.staff_profiles for delete to authenticated
  using (private.is_admin());

grant select on public.pelerinages_config, public.edition_settings, public.payment_slots to anon, authenticated;
grant insert, update, delete on public.pelerinages_config, public.edition_settings, public.payment_slots to authenticated;
revoke insert, update, delete on public.pelerinages_config, public.edition_settings, public.payment_slots from public, anon;
drop policy if exists public_read_pelerinages_config on public.pelerinages_config;
create policy public_read_pelerinages_config
  on public.pelerinages_config for select to anon, authenticated using (true);
drop policy if exists admin_manage_pelerinages_config on public.pelerinages_config;
create policy admin_manage_pelerinages_config
  on public.pelerinages_config for all to authenticated
  using (private.is_admin()) with check (private.is_admin());
drop policy if exists public_read_edition_settings on public.edition_settings;
create policy public_read_edition_settings
  on public.edition_settings for select to anon, authenticated using (true);
drop policy if exists admin_manage_edition_settings on public.edition_settings;
create policy admin_manage_edition_settings
  on public.edition_settings for all to authenticated
  using (private.is_admin()) with check (private.is_admin());
drop policy if exists public_read_payment_slots on public.payment_slots;
create policy public_read_payment_slots
  on public.payment_slots for select to anon, authenticated using (true);
drop policy if exists admin_manage_payment_slots on public.payment_slots;
create policy admin_manage_payment_slots
  on public.payment_slots for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

revoke all on public.parishes, public.ceb from public, anon;
grant select, insert, update, delete on public.parishes, public.ceb to authenticated;
grant usage, select on sequence public.ceb_id_seq to authenticated;
drop policy if exists staff_read_parishes on public.parishes;
create policy staff_read_parishes
  on public.parishes for select to authenticated using (private.is_staff());
drop policy if exists admin_manage_parishes on public.parishes;
create policy admin_manage_parishes
  on public.parishes for all to authenticated
  using (private.is_admin()) with check (private.is_admin());
drop policy if exists staff_read_ceb on public.ceb;
create policy staff_read_ceb
  on public.ceb for select to authenticated using (private.is_staff());
drop policy if exists admin_manage_ceb on public.ceb;
create policy admin_manage_ceb
  on public.ceb for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

revoke all on public.pilgrims from public, anon;
grant select, insert, update, delete on public.pilgrims to authenticated;
revoke insert on public.pilgrims from anon;
drop policy if exists public_submit_pending_pilgrims on public.pilgrims;
drop policy if exists public_submit_pending_pilgrims_auth on public.pilgrims;
drop policy if exists authenticated_submit_own_pending on public.pilgrims;
create policy public_submit_pending_pilgrims_auth
  on public.pilgrims for insert to authenticated
  with check (
    statut = 'en_attente'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.staff_profiles sp
      where sp.user_id = (select auth.uid())
        and sp.role = 'pelerin'
        and sp.status = 'active'
    )
    and exists (
      select 1
      from public.pelerinages_config pc
      join public.edition_settings es
        on es.pel = pc.pub_pel and es.ed = pc.pub_ed
      where pc.id = 1
        and pc.pub_pel = public.pilgrims.pel
        and pc.pub_ed = public.pilgrims.ed
        and coalesce((pc.open_p ->> public.pilgrims.pel)::boolean, true)
        and (
          not es.win_on
          or (
            (es.win_start is null or current_date >= es.win_start)
            and (es.win_end is null or current_date <= es.win_end)
          )
        )
    )
  );
drop policy if exists staff_read_parish_pilgrims on public.pilgrims;
create policy staff_read_parish_pilgrims
  on public.pilgrims for select to authenticated
  using (private.can_access_parish(parish_id));
drop policy if exists staff_insert_parish_pilgrims on public.pilgrims;
create policy staff_insert_parish_pilgrims
  on public.pilgrims for insert to authenticated
  with check (private.can_access_parish(parish_id));
drop policy if exists staff_update_parish_pilgrims on public.pilgrims;
create policy staff_update_parish_pilgrims
  on public.pilgrims for update to authenticated
  using (private.can_access_parish(parish_id))
  with check (private.can_access_parish(parish_id));
drop policy if exists admin_delete_pilgrims on public.pilgrims;
create policy admin_delete_pilgrims
  on public.pilgrims for delete to authenticated
  using (private.is_admin());

revoke all on public.payments from public, anon;
grant select, insert, update, delete on public.payments to authenticated;
grant usage, select on sequence public.payments_id_seq to authenticated;
drop policy if exists staff_read_parish_payments on public.payments;
create policy staff_read_parish_payments
  on public.payments for select to authenticated
  using (private.can_access_pilgrim(code));
drop policy if exists staff_insert_parish_payments on public.payments;
create policy staff_insert_parish_payments
  on public.payments for insert to authenticated
  with check (private.can_access_pilgrim(code));
drop policy if exists staff_update_parish_payments on public.payments;
create policy staff_update_parish_payments
  on public.payments for update to authenticated
  using (private.can_access_pilgrim(code))
  with check (private.can_access_pilgrim(code));
drop policy if exists admin_delete_payments on public.payments;
create policy admin_delete_payments
  on public.payments for delete to authenticated
  using (private.is_admin());

revoke all on public.audit_log from public, anon;
grant select, insert, update, delete on public.audit_log to authenticated;
grant usage, select on sequence public.audit_log_id_seq to authenticated;
drop policy if exists admin_manage_audit_log on public.audit_log;
create policy admin_manage_audit_log
  on public.audit_log for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

revoke all on public.accounts from public, anon, authenticated;

-- After creating the first user in Supabase Auth, promote that verified account
-- once from the SQL Editor. Replace the email and display name first:
-- insert into public.staff_profiles (user_id, display_name, role, parish_id)
-- select id, 'Administrateur', 'admin', null
-- from auth.users
-- where lower(email) = lower('admin@example.com')
-- on conflict (user_id) do update
-- set display_name = excluded.display_name, role = 'admin', parish_id = null;

commit;

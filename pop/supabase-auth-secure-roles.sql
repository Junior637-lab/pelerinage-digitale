-- SECURE AUTH / ROLES MIGRATION (manual execution only)
-- Run AFTER supabase.sql and supabase-security.sql.
-- This script removes insecure self-admin role assignment and adds pilgrim profiles,
-- plus a one-time, server-authorized first-admin bootstrap.
-- NO DATA DELETION.

begin;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Keep/normalize settings table but disable self-admin.
create table if not exists public.auth_settings (
  id integer primary key check (id = 1),
  allow_self_admin boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.auth_settings (id, allow_self_admin)
values (1, false)
on conflict (id) do update set allow_self_admin = false, updated_at = now();
alter table public.auth_settings enable row level security;
revoke all on public.auth_settings from public, anon, authenticated;

-- Profiles: source of truth for roles.
alter table public.staff_profiles add column if not exists email text;
alter table public.staff_profiles add column if not exists phone text;
alter table public.staff_profiles add column if not exists prenom text;
alter table public.staff_profiles add column if not exists nom text;
alter table public.staff_profiles add column if not exists status text not null default 'active';
alter table public.staff_profiles add column if not exists updated_at timestamptz not null default now();

do $$
declare c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.staff_profiles'::regclass
      and contype = 'c'
      and (
        pg_get_constraintdef(oid) ilike '%role%'
        or pg_get_constraintdef(oid) ilike '%parish_id%'
        or pg_get_constraintdef(oid) ilike '%status%'
      )
  loop
    execute format('alter table public.staff_profiles drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.staff_profiles
  add constraint staff_profiles_role_check
    check (role in ('admin', 'paroisse', 'pelerin')),
  add constraint staff_profiles_role_parish_check
    check (
      (role = 'admin' and parish_id is null)
      or (role = 'pelerin' and parish_id is null)
      or (role = 'paroisse' and parish_id is not null)
    ),
  add constraint staff_profiles_status_check
    check (status in ('active', 'pending', 'disabled'));

alter table public.pilgrims
  add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists idx_pilgrims_user_id on public.pilgrims (user_id);

-- A server-only, one-time bootstrap path for the first administrator.
create or replace function public.claim_first_admin(
  p_user_id uuid,
  p_display_name text,
  p_nom text,
  p_prenom text,
  p_phone text
)
returns public.staff_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.staff_profiles;
begin
  if p_user_id is null or not exists (
    select 1 from auth.users where id = p_user_id
  ) then
    raise exception 'Compte utilisateur introuvable.';
  end if;

  perform 1 from public.auth_settings where id = 1 for update;
  if not found then
    raise exception 'Configuration de sécurité introuvable.';
  end if;

  if exists (
    select 1 from public.staff_profiles
    where role = 'admin' and status = 'active'
  ) then
    raise exception 'Le premier administrateur est déjà configuré.';
  end if;

  insert into public.staff_profiles (
    user_id, display_name, nom, prenom, phone, email,
    role, parish_id, status, updated_at
  )
  values (
    p_user_id,
    coalesce(nullif(trim(coalesce(p_display_name, '')), ''), 'Administrateur'),
    nullif(trim(coalesce(p_nom, '')), ''),
    nullif(trim(coalesce(p_prenom, '')), ''),
    nullif(trim(coalesce(p_phone, '')), ''),
    (select email from auth.users where id = p_user_id),
    'admin', null, 'active', now()
  )
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        nom = excluded.nom,
        prenom = excluded.prenom,
        phone = excluded.phone,
        email = excluded.email,
        role = 'admin',
        parish_id = null,
        status = 'active',
        updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.claim_first_admin(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_first_admin(uuid, text, text, text, text) to service_role;

-- Role helpers (server source of truth)
create or replace function private.is_staff()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and role in ('admin','paroisse') and status = 'active'
  );
$$;

create or replace function private.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and role = 'admin' and status = 'active'
  );
$$;

create or replace function private.can_access_parish(target_parish_id integer)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and status = 'active'
      and (role = 'admin' or (role = 'paroisse' and parish_id = target_parish_id))
  );
$$;

create or replace function private.can_access_pilgrim(target_code text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.pilgrims p
    where p.code = target_code
      and (private.can_access_parish(p.parish_id) or p.user_id = auth.uid())
  );
$$;

create or replace function private.owns_pilgrim(target_code text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.pilgrims
    where code = target_code and user_id = auth.uid()
  );
$$;

revoke all on function private.is_staff() from public, anon, authenticated;
revoke all on function private.is_admin() from public, anon, authenticated;
revoke all on function private.can_access_parish(integer) from public, anon, authenticated;
revoke all on function private.can_access_pilgrim(text) from public, anon, authenticated;
revoke all on function private.owns_pilgrim(text) from public, anon, authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.can_access_parish(integer) to authenticated;
grant execute on function private.can_access_pilgrim(text) to authenticated;
grant execute on function private.owns_pilgrim(text) to authenticated;

-- Pelerin profile creation only. Never assigns admin.
create or replace function public.ensure_pelerin_profile(
  p_nom text default null,
  p_prenom text default null,
  p_phone text default null,
  p_display_name text default null
)
returns public.staff_profiles
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_meta jsonb;
  v_nom text;
  v_prenom text;
  v_phone text;
  v_name text;
  v_existing public.staff_profiles;
  v_row public.staff_profiles;
begin
  if v_uid is null then
    raise exception 'Connexion requise.';
  end if;

  select email, raw_user_meta_data into v_email, v_meta
  from auth.users where id = v_uid;

  select * into v_existing from public.staff_profiles where user_id = v_uid;
  if found and v_existing.role <> 'pelerin' then
    return v_existing; -- never downgrade/escalate staff/admin
  end if;

  v_nom := nullif(trim(coalesce(p_nom, v_meta ->> 'nom', '')), '');
  v_prenom := nullif(trim(coalesce(p_prenom, v_meta ->> 'prenom', '')), '');
  v_phone := nullif(trim(coalesce(p_phone, v_meta ->> 'phone', '')), '');
  v_name := nullif(trim(coalesce(
    p_display_name,
    nullif(trim(coalesce(v_prenom,'') || ' ' || trim(coalesce(v_nom,''))), ''),
    v_meta ->> 'display_name',
    v_meta ->> 'full_name',
    v_meta ->> 'name',
    v_email,
    'Pelerin'
  )), '');

  insert into public.staff_profiles as sp (user_id, display_name, nom, prenom, phone, email, role, parish_id, status)
  values (v_uid, v_name, v_nom, v_prenom, v_phone, v_email, 'pelerin', null, 'active')
  on conflict (user_id) do update set
    display_name = coalesce(excluded.display_name, sp.display_name),
    nom = coalesce(excluded.nom, sp.nom),
    prenom = coalesce(excluded.prenom, sp.prenom),
    phone = coalesce(excluded.phone, sp.phone),
    email = coalesce(excluded.email, sp.email),
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.ensure_pelerin_profile(text,text,text,text) from public, anon;
grant execute on function public.ensure_pelerin_profile(text,text,text,text) to authenticated;

-- One-time bootstrap: allows the FIRST admin account only when no active admin exists.
-- This avoids invitation flow while keeping admin creation controlled.
create or replace function public.bootstrap_first_admin(p_display_name text default null)
returns public.staff_profiles
language plpgsql security definer set search_path = ''
as $
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_row public.staff_profiles;
  v_admin_exists boolean;
begin
  if v_uid is null then
    raise exception 'Connexion requise.';
  end if;

  select exists (
    select 1 from public.staff_profiles where role = 'admin' and status = 'active'
  ) into v_admin_exists;

  if v_admin_exists then
    raise exception 'Un administrateur existe déjà. Demandez à un administrateur de vous attribuer le rôle.';
  end if;

  select email into v_email from auth.users where id = v_uid;
  v_name := nullif(trim(coalesce(p_display_name, v_email, 'Administrateur')), '');

  insert into public.staff_profiles as sp (user_id, display_name, email, role, parish_id, status)
  values (v_uid, v_name, v_email, 'admin', null, 'active')
  on conflict (user_id) do update set
    display_name = coalesce(excluded.display_name, sp.display_name),
    email = coalesce(excluded.email, sp.email),
    role = 'admin',
    parish_id = null,
    status = 'active',
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$;

revoke all on function public.bootstrap_first_admin(text) from public, anon;
grant execute on function public.bootstrap_first_admin(text) to authenticated;

-- Disable insecure old RPC if it exists.
revoke all on function public.claim_auth_role(text, text) from public, anon, authenticated;

-- RLS: profiles
drop policy if exists staff_profiles_select_self_or_admin on public.staff_profiles;
create policy staff_profiles_select_self_or_admin
  on public.staff_profiles for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());

drop policy if exists staff_profiles_self_insert_pelerin on public.staff_profiles;
create policy staff_profiles_self_insert_pelerin
  on public.staff_profiles for insert to authenticated
  with check (user_id = (select auth.uid()) and role = 'pelerin' and status = 'active' and parish_id is null);

drop policy if exists staff_profiles_self_update_pelerin on public.staff_profiles;
create policy staff_profiles_self_update_pelerin
  on public.staff_profiles for update to authenticated
  using (user_id = (select auth.uid()) and role = 'pelerin')
  with check (user_id = (select auth.uid()) and role = 'pelerin' and status = 'active' and parish_id is null);

drop policy if exists staff_profiles_admin_insert on public.staff_profiles;
create policy staff_profiles_admin_insert on public.staff_profiles for insert to authenticated
  with check (private.is_admin());
drop policy if exists staff_profiles_admin_update on public.staff_profiles;
create policy staff_profiles_admin_update on public.staff_profiles for update to authenticated
  using (private.is_admin()) with check (private.is_admin());
drop policy if exists staff_profiles_admin_delete on public.staff_profiles;
create policy staff_profiles_admin_delete on public.staff_profiles for delete to authenticated
  using (private.is_admin());

-- Public registrations require an active pilgrim account and the administrator-published edition.
revoke insert on public.pilgrims from anon;
drop policy if exists public_submit_pending_pilgrims on public.pilgrims;
drop policy if exists authenticated_submit_own_pending on public.pilgrims;
create policy authenticated_submit_own_pending
  on public.pilgrims for insert to authenticated
  with check (
    statut = 'en_attente'
    and (
      (
        user_id = (select auth.uid())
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
      )
      or private.can_access_parish(parish_id)
    )
  );

drop policy if exists pilgrims_select_own on public.pilgrims;
create policy pilgrims_select_own
  on public.pilgrims for select to authenticated
  using (user_id = (select auth.uid()) or private.can_access_parish(parish_id));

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

-- Payments: staff scoped + owner can read own
drop policy if exists payments_select_own on public.payments;
create policy payments_select_own
  on public.payments for select to authenticated
  using (private.owns_pilgrim(code) or private.can_access_pilgrim(code));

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

commit;

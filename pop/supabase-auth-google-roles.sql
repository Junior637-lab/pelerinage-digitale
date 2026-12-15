-- Authentication Google + rôles « pèlerin » / « administrateur ».
-- À exécuter dans l'éditeur SQL Supabase APRÈS supabase.sql et supabase-security.sql.
--
-- ⚠️ RÉGLAGE CHOISI : allow_self_admin = true.
-- Toute personne qui s'inscrit en choisissant « Administrateur » obtient donc
-- immédiatement les droits complets. Pour désactiver ce comportement plus tard :
--   update public.auth_settings set allow_self_admin = false, updated_at = now() where id = 1;

begin;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- 1. Réglage global (lu uniquement par une fonction security definer).
create table if not exists public.auth_settings (
  id integer primary key check (id = 1),
  allow_self_admin boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.auth_settings (id, allow_self_admin)
values (1, true)
on conflict (id) do nothing;
alter table public.auth_settings enable row level security;

-- 2. Le profil peut maintenant être « pelerin », « admin » ou « paroisse ».
alter table public.staff_profiles add column if not exists status text not null default 'active';
alter table public.staff_profiles add column if not exists updated_at timestamptz not null default now();

-- Supprime les anciennes contraintes de rôles (le script d'origine les crée sans
-- nom explicite : on les identifie via leur définition, pas via leur nom).
do $$
declare c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.staff_profiles'::regclass
      and contype = 'c'
      and (pg_get_constraintdef(oid) ilike '%role%'
        or pg_get_constraintdef(oid) ilike '%parish_id%')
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
    check (status in ('active', 'pending'));

-- 3. Liens entre un compte Auth et ses propres inscriptions.
alter table public.pilgrims
  add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists idx_pilgrims_user_id on public.pilgrims (user_id);

-- 4. Fonctions de sécurité mises à jour : un pèlerin n'est pas un « staff ».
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
      and role in ('admin', 'paroisse')
      and status = 'active'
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
      and status = 'active'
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
      and status = 'active'
      and (
        role = 'admin'
        or (role = 'paroisse' and parish_id = target_parish_id)
      )
  );
$$;

create or replace function private.owns_pilgrim(target_code text)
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
      and user_id = auth.uid()
  );
$$;

revoke all on function private.is_staff() from public, anon, authenticated;
revoke all on function private.is_admin() from public, anon, authenticated;
revoke all on function private.can_access_parish(integer) from public, anon, authenticated;
revoke all on function private.owns_pilgrim(text) from public, anon, authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.can_access_parish(integer) to authenticated;
grant execute on function private.owns_pilgrim(text) to authenticated;

-- 5. Création du profil au moment de l'inscription (e-mail ou Google).
--    Le rôle n'est jamais modifié ensuite : pas d'élévation de privilèges après coup.
create or replace function public.claim_auth_role(p_role text, p_display_name text)
returns public.staff_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := lower(trim(coalesce(p_role, 'pelerin')));
  v_allow_admin boolean := false;
  v_row public.staff_profiles;
begin
  if v_uid is null then
    raise exception 'Connexion requise.';
  end if;

  if v_role in ('administrateur', 'administrateur général') then
    v_role := 'admin';
  elsif v_role in ('pèlerin', 'pelerin') then
    v_role := 'pelerin';
  end if;

  if v_role not in ('pelerin', 'admin') then
    raise exception 'Rôle invalide.';
  end if;

  select allow_self_admin into v_allow_admin
  from public.auth_settings
  where id = 1;

  if v_role = 'admin' and coalesce(v_allow_admin, false) is not true then
    raise exception 'La création directe de compte administrateur est désactivée.';
  end if;

  insert into public.staff_profiles (user_id, display_name, role, parish_id, status)
  values (
    v_uid,
    coalesce(
      nullif(trim(coalesce(p_display_name, '')), ''),
      (select nullif(email, '') from auth.users where id = v_uid),
      'Pèlerin'
    ),
    v_role,
    null,
    'active'
  )
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.claim_auth_role(text, text) from public, anon;
grant execute on function public.claim_auth_role(text, text) to authenticated;

-- 6. RLS : un pèlerin lit ses inscriptions et ses paiements ; les gestionnaires
--    gardent leurs droits existants.
drop policy if exists pilgrims_select_own on public.pilgrims;
create policy pilgrims_select_own
  on public.pilgrims for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists authenticated_submit_own_pending on public.pilgrims;
create policy authenticated_submit_own_pending
  on public.pilgrims for insert to authenticated
  with check (statut = 'en_attente' and user_id = (select auth.uid()));

-- Remplace l'ancienne policy authentifiée trop large (n'importe quelle ligne).
drop policy if exists public_submit_pending_pilgrims_auth on public.pilgrims;

drop policy if exists payments_select_own on public.payments;
create policy payments_select_own
  on public.payments for select to authenticated
  using (private.owns_pilgrim(code));

commit;

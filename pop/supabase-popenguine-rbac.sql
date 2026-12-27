-- ============================================================================
-- PÈLERINAGE DE POPENGUINE — ARCHITECTURE COMPLÈTE RBAC, CAMPAGNES,
-- DEMANDES RESPONSABLE CEB, CLÉS D'ACCÈS ET VALIDATION PAIEMENT WAVE / OM
-- ============================================================================
-- À exécuter dans l'éditeur SQL Supabase APRÈS :
--   1. supabase.sql
--   2. supabase-security.sql
--   3. supabase-auth-secure-roles.sql
--   4. supabase-ceb-workflows.sql
-- Migration additive : aucune donnée existante n'est supprimée.
-- ============================================================================

begin;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 1. CAMPAGNES DE PÈLERINAGE (aucune ouverte par défaut)
-- ----------------------------------------------------------------------------
create table if not exists public.pilgrimage_campaigns (
  id bigserial primary key,
  pel text not null default 'POPENGUINE' check (pel in ('POPENGUINE', 'JMJ', 'TEMENTO', 'ENFANTS')),
  edition_year integer not null check (edition_year between 2000 and 2099),
  title text not null,
  description text not null default '',
  important_dates text not null default '',
  pilgrimage_start date,
  pilgrimage_end date,
  registration_start timestamptz,
  registration_end timestamptz,
  tar_badge integer not null default 0 check (tar_badge >= 0),
  tar_transport integer not null default 0 check (tar_transport >= 0),
  tar_hebergement integer not null default 0 check (tar_hebergement >= 0),
  tar_repas integer not null default 0 check (tar_repas >= 0),
  status text not null default 'brouillon' check (status in ('brouillon', 'ouvert', 'ferme', 'termine')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (pel, edition_year, title)
);

create index if not exists idx_pilgrimage_campaigns_status on public.pilgrimage_campaigns (status, edition_year desc);

alter table public.pilgrimage_campaigns enable row level security;
revoke all on public.pilgrimage_campaigns from public, anon, authenticated;
grant select on public.pilgrimage_campaigns to anon, authenticated;
grant insert, update, delete on public.pilgrimage_campaigns to authenticated;
grant usage, select on sequence public.pilgrimage_campaigns_id_seq to authenticated, service_role;

drop policy if exists campaigns_public_read_non_draft on public.pilgrimage_campaigns;
create policy campaigns_public_read_non_draft
  on public.pilgrimage_campaigns for select to anon, authenticated
  using (status <> 'brouillon');

drop policy if exists campaigns_admin_read_all on public.pilgrimage_campaigns;
create policy campaigns_admin_read_all
  on public.pilgrimage_campaigns for select to authenticated
  using (private.is_admin());

drop policy if exists campaigns_admin_manage on public.pilgrimage_campaigns;
create policy campaigns_admin_manage
  on public.pilgrimage_campaigns for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- Lier les inscriptions à une campagne précise + empêcher les doublons
alter table public.pilgrims
  add column if not exists campaign_id bigint references public.pilgrimage_campaigns(id) on delete restrict;

create index if not exists idx_pilgrims_campaign_id on public.pilgrims (campaign_id);
create unique index if not exists idx_pilgrims_unique_user_campaign
  on public.pilgrims (campaign_id, user_id)
  where campaign_id is not null and user_id is not null and statut not in ('annule', 'annulee');

-- ----------------------------------------------------------------------------
-- 2. PROFILS : modification sécurisée de son propre profil sans escalade
-- ----------------------------------------------------------------------------
create or replace function public.update_my_profile(
  p_prenom text,
  p_nom text,
  p_phone text
)
returns public.staff_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_prenom text := nullif(trim(coalesce(p_prenom, '')), '');
  v_nom text := nullif(trim(coalesce(p_nom, '')), '');
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_display text;
  v_row public.staff_profiles;
begin
  if v_uid is null then
    raise exception 'Connexion requise.';
  end if;

  v_display := nullif(trim(coalesce(v_prenom, '') || ' ' || coalesce(v_nom, '')), '');

  update public.staff_profiles
  set prenom = coalesce(v_prenom, prenom),
      nom = coalesce(v_nom, nom),
      phone = coalesce(v_phone, phone),
      display_name = coalesce(v_display, display_name),
      updated_at = now()
  where user_id = v_uid
  returning * into v_row;

  if not found then
    raise exception 'Profil utilisateur introuvable.';
  end if;

  return v_row;
end;
$$;

revoke all on function public.update_my_profile(text, text, text) from public, anon;
grant execute on function public.update_my_profile(text, text, text) to authenticated;

-- Mise à jour sécurisée de la photo de badge d'une inscription par son pèlerin
create or replace function public.update_my_pilgrim_photo(
  p_code text,
  p_photo text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pilgrim public.pilgrims;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise.';
  end if;
  if p_photo is null or length(trim(p_photo)) = 0 or left(trim(p_photo), 11) <> 'data:image/' then
    raise exception 'Format de photo invalide.';
  end if;
  if length(p_photo) > 600000 then
    raise exception 'Photo trop volumineuse. Choisissez une image plus légère.';
  end if;

  select * into v_pilgrim from public.pilgrims
  where code = p_code and user_id = auth.uid() for update;
  if not found then
    raise exception 'Inscription introuvable.';
  end if;
  if v_pilgrim.statut in ('annule', 'annulee', 'refuse') then
    raise exception 'Cette inscription ne peut plus être modifiée.';
  end if;

  update public.pilgrims
  set photo = p_photo
  where code = p_code;
end;
$$;

revoke all on function public.update_my_pilgrim_photo(text, text) from public, anon;
grant execute on function public.update_my_pilgrim_photo(text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 2b. CRÉATION SIMPLIFIÉE DE COMPTE ADMINISTRATEUR (LIMITE STRICTE : 3 MAX)
-- ----------------------------------------------------------------------------
create or replace function private.enforce_max_three_admins()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if new.role = 'admin' and (tg_op = 'INSERT' or old.role <> 'admin') then
    select count(*) into v_count
    from public.staff_profiles
    where role = 'admin'
      and user_id <> new.user_id;
    if v_count >= 3 then
      raise exception 'La limite maximale de 3 administrateurs est déjà atteinte.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_max_three_admins on public.staff_profiles;
create trigger enforce_max_three_admins
  before insert or update of role on public.staff_profiles
  for each row execute function private.enforce_max_three_admins();

create or replace function public.register_owner_admin(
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
  v_uid uuid := auth.uid();
  v_email text;
  v_admin_count integer;
  v_existing public.staff_profiles;
  v_display text;
  v_row public.staff_profiles;
begin
  if v_uid is null then
    raise exception 'Connexion requise.';
  end if;

  insert into public.auth_settings (id, allow_self_admin)
  values (1, false)
  on conflict (id) do nothing;

  perform 1 from public.auth_settings where id = 1 for update;

  select * into v_existing from public.staff_profiles where user_id = v_uid;
  if found and v_existing.role = 'admin' then
    return v_existing;
  end if;

  select count(*) into v_admin_count
  from public.staff_profiles
  where role = 'admin';

  if v_admin_count >= 3 then
    raise exception 'La limite maximale de 3 comptes administrateurs est déjà atteinte.';
  end if;

  select email into v_email from auth.users where id = v_uid;
  v_display := coalesce(
    nullif(trim(coalesce(p_prenom, '') || ' ' || coalesce(p_nom, '')), ''),
    v_email,
    'Administrateur'
  );

  insert into public.staff_profiles (
    user_id, display_name, nom, prenom, phone, email, role, parish_id, status, updated_at
  )
  values (
    v_uid, v_display,
    nullif(trim(coalesce(p_nom, '')), ''),
    nullif(trim(coalesce(p_prenom, '')), ''),
    nullif(trim(coalesce(p_phone, '')), ''),
    v_email, 'admin', null, 'active', now()
  )
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        nom = coalesce(excluded.nom, staff_profiles.nom),
        prenom = coalesce(excluded.prenom, staff_profiles.prenom),
        phone = coalesce(excluded.phone, staff_profiles.phone),
        email = coalesce(excluded.email, staff_profiles.email),
        role = 'admin',
        parish_id = null,
        status = 'active',
        updated_at = now()
  returning * into v_row;

  insert into public.audit_events (actor_id, entity_type, entity_id, action, after_data)
  values (
    v_uid, 'staff_profile', v_uid::text, 'admin_created',
    jsonb_build_object('email', v_email, 'admin_count', v_admin_count + 1)
  );

  return v_row;
end;
$$;

revoke all on function public.register_owner_admin(text, text, text) from public, anon;
grant execute on function public.register_owner_admin(text, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. DEMANDES DE COMPTE RESPONSABLE CEB & CLÉS D'ACCÈS UNIQUES
-- ----------------------------------------------------------------------------
create table if not exists public.ceb_responsable_requests (
  id bigserial primary key,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  parish_id integer references public.parishes(id) on delete set null,
  requested_ceb_id bigint references public.ceb(id) on delete set null,
  motif text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  rejection_reason text not null default '',
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ceb_resp_requests_status on public.ceb_responsable_requests (status, created_at desc);

alter table public.ceb_responsable_requests enable row level security;
revoke all on public.ceb_responsable_requests from public, anon, authenticated;
grant select on public.ceb_responsable_requests to authenticated;
grant usage, select on sequence public.ceb_responsable_requests_id_seq to authenticated, service_role;

drop policy if exists ceb_resp_requests_read_own_or_admin on public.ceb_responsable_requests;
create policy ceb_resp_requests_read_own_or_admin
  on public.ceb_responsable_requests for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());

-- Enrichir ceb_invitations pour lier une clé à un responsable précis et gérer le renouvellement
alter table public.ceb_invitations
  add column if not exists target_user_id uuid references auth.users(id) on delete cascade,
  add column if not exists request_id bigint references public.ceb_responsable_requests(id) on delete set null,
  add column if not exists renewed_from_id uuid references public.ceb_invitations(id) on delete set null;

create index if not exists idx_ceb_invitations_target_user on public.ceb_invitations (target_user_id, created_at desc);

-- Enrichir ceb_responsables : permission de validation + contrôle mono-CEB par défaut
alter table public.ceb_responsables
  add column if not exists can_validate_registrations boolean not null default true,
  add column if not exists allow_multi_ceb boolean not null default false;

-- Lecture publique (authentifiée) des CEB actives + gestion admin complète
drop policy if exists ceb_active_directory_read on public.ceb;
create policy ceb_active_directory_read on public.ceb
  for select to anon, authenticated
  using (is_active or private.is_admin());

drop policy if exists public_read_parishes on public.parishes;
create policy public_read_parishes on public.parishes
  for select to anon, authenticated
  using (true);
grant select on public.parishes, public.ceb to anon;

-- Permet à un pèlerin authentifié d'utiliser ou de créer sa CEB lors de l'inscription
create or replace function public.ensure_ceb(
  p_parish_id integer,
  p_nom text
)
returns public.ceb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nom text := nullif(regexp_replace(trim(coalesce(p_nom, '')), '\s+', ' ', 'g'), '');
  v_ceb public.ceb;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise.';
  end if;
  if p_parish_id is null or not exists (select 1 from public.parishes where id = p_parish_id) then
    raise exception 'Paroisse invalide.';
  end if;
  if v_nom is null or length(v_nom) < 2 then
    raise exception 'Veuillez saisir le nom de votre CEB (au moins 2 caractères).';
  end if;
  if length(v_nom) > 120 then
    raise exception 'Le nom de la CEB est trop long.';
  end if;

  select * into v_ceb
  from public.ceb
  where parish_id = p_parish_id
    and lower(regexp_replace(trim(nom), '\s+', ' ', 'g')) = lower(v_nom)
  limit 1;

  if v_ceb.id is null then
    insert into public.ceb (parish_id, nom, is_active)
    values (p_parish_id, v_nom, true)
    on conflict (parish_id, nom) do update set is_active = true
    returning * into v_ceb;
  elsif not v_ceb.is_active then
    update public.ceb set is_active = true where id = v_ceb.id returning * into v_ceb;
  end if;

  return v_ceb;
end;
$$;

revoke all on function public.ensure_ceb(integer, text) from public, anon;
grant execute on function public.ensure_ceb(integer, text) to authenticated;

-- Inscription d'un futur Responsable de CEB (statut = 'pending' obligatoire)
-- Crée automatiquement la CEB dans public.ceb si le responsable saisit le nom de sa CEB.
drop function if exists public.register_responsable_request(text, text, text, integer, bigint, text);
create or replace function public.register_responsable_request(
  p_nom text,
  p_prenom text,
  p_phone text,
  p_parish_id integer default null,
  p_ceb_id bigint default null,
  p_motif text default '',
  p_ceb_name text default null
)
returns public.ceb_responsable_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_existing public.staff_profiles;
  v_req public.ceb_responsable_requests;
  v_display text;
  v_ceb_id bigint := p_ceb_id;
  v_ceb_name text := nullif(trim(coalesce(p_ceb_name, '')), '');
begin
  if v_uid is null then
    raise exception 'Connexion requise.';
  end if;

  select email into v_email from auth.users where id = v_uid;
  select * into v_existing from public.staff_profiles where user_id = v_uid;

  if found and v_existing.role = 'admin' then
    raise exception 'Un administrateur ne peut pas demander un compte responsable CEB.';
  end if;
  if found and v_existing.role = 'responsable_ceb' and v_existing.status = 'active' then
    raise exception 'Votre compte responsable CEB est déjà actif.';
  end if;

  if v_ceb_id is not null and not exists (
    select 1 from public.ceb where id = v_ceb_id and is_active
  ) then
    raise exception 'La CEB demandée est introuvable ou inactive.';
  end if;

  if v_ceb_id is null and v_ceb_name is not null and p_parish_id is not null then
    select id into v_ceb_id
    from public.ceb
    where parish_id = p_parish_id
      and lower(trim(nom)) = lower(v_ceb_name)
    limit 1;

    if v_ceb_id is null then
      insert into public.ceb (parish_id, nom, is_active)
      values (p_parish_id, v_ceb_name, true)
      on conflict (parish_id, nom) do update set is_active = true
      returning id into v_ceb_id;
    else
      update public.ceb set is_active = true where id = v_ceb_id and not is_active;
    end if;
  end if;

  v_display := coalesce(
    nullif(trim(coalesce(p_prenom, '') || ' ' || coalesce(p_nom, '')), ''),
    v_email,
    'Responsable CEB'
  );

  insert into public.staff_profiles (
    user_id, display_name, nom, prenom, phone, email, role, parish_id, status, updated_at
  )
  values (
    v_uid, v_display,
    nullif(trim(coalesce(p_nom, '')), ''),
    nullif(trim(coalesce(p_prenom, '')), ''),
    nullif(trim(coalesce(p_phone, '')), ''),
    v_email,
    'responsable_ceb',
    null,
    'pending',
    now()
  )
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        nom = coalesce(excluded.nom, staff_profiles.nom),
        prenom = coalesce(excluded.prenom, staff_profiles.prenom),
        phone = coalesce(excluded.phone, staff_profiles.phone),
        email = coalesce(excluded.email, staff_profiles.email),
        role = 'responsable_ceb',
        parish_id = null,
        status = 'pending',
        updated_at = now();

  insert into public.ceb_responsable_requests (
    user_id, parish_id, requested_ceb_id, motif, status, rejection_reason, updated_at
  )
  values (
    v_uid, p_parish_id, v_ceb_id, coalesce(trim(p_motif), ''), 'pending', '', now()
  )
  on conflict (user_id) do update
    set parish_id = excluded.parish_id,
        requested_ceb_id = excluded.requested_ceb_id,
        motif = excluded.motif,
        status = 'pending',
        rejection_reason = '',
        reviewed_by = null,
        reviewed_at = null,
        updated_at = now()
  returning * into v_req;

  insert into public.audit_events (actor_id, entity_type, entity_id, action, after_data)
  values (
    v_uid, 'responsable_request', v_req.id::text, 'request_submitted',
    jsonb_build_object('user_id', v_uid, 'ceb_id', v_ceb_id, 'parish_id', p_parish_id)
  );

  insert into public.notifications (user_id, kind, message, entity_type, entity_id)
  select sp.user_id, 'responsable_request',
    'Nouvelle demande de compte Responsable de CEB en attente de validation (' || v_display || ').',
    'responsable_request', v_req.id::text
  from public.staff_profiles sp
  where sp.role = 'admin' and sp.status = 'active';

  return v_req;
end;
$$;

revoke all on function public.register_responsable_request(text, text, text, integer, bigint, text, text) from public, anon;
grant execute on function public.register_responsable_request(text, text, text, integer, bigint, text, text) to authenticated;

-- Validation ou rejet d'une demande par l'administrateur
create or replace function public.review_responsable_request(
  p_request_id bigint,
  p_decision text,
  p_ceb_id bigint default null,
  p_reason text default ''
)
returns public.ceb_responsable_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.ceb_responsable_requests;
  v_ceb_id bigint;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if not private.is_admin() then
    raise exception 'Accès administrateur requis.';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Décision invalide.';
  end if;

  select * into v_req from public.ceb_responsable_requests where id = p_request_id for update;
  if not found then
    raise exception 'Demande introuvable.';
  end if;

  v_ceb_id := coalesce(p_ceb_id, v_req.requested_ceb_id);
  if p_decision = 'approved' then
    if v_ceb_id is null or not exists (select 1 from public.ceb where id = v_ceb_id and is_active) then
      raise exception 'Sélectionnez une CEB active pour approuver la demande.';
    end if;
  elsif length(v_reason) < 4 then
    raise exception 'Indiquez le motif du rejet.';
  end if;

  update public.ceb_responsable_requests
  set status = p_decision,
      requested_ceb_id = coalesce(v_ceb_id, requested_ceb_id),
      rejection_reason = case when p_decision = 'rejected' then v_reason else '' end,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      updated_at = now()
  where id = p_request_id
  returning * into v_req;

  if p_decision = 'approved' then
    insert into public.ceb_responsables (
      ceb_id, user_id, assignment_role, status, assigned_by, can_validate_registrations
    )
    values (
      v_ceb_id,
      v_req.user_id,
      case when exists (
        select 1 from public.ceb_responsables
        where ceb_id = v_ceb_id and assignment_role = 'principal' and status = 'active' and user_id <> v_req.user_id
      ) then 'adjoint' else 'principal' end,
      'active',
      auth.uid(),
      true
    )
    on conflict (ceb_id, user_id) do update
      set status = 'active',
          assigned_by = auth.uid(),
          can_validate_registrations = true;

    update public.staff_profiles
    set role = 'responsable_ceb', parish_id = null, status = 'active', updated_at = now()
    where user_id = v_req.user_id;
  elsif p_decision = 'rejected' then
    update public.staff_profiles
    set status = 'disabled', updated_at = now()
    where user_id = v_req.user_id and role = 'responsable_ceb';
  end if;

  insert into public.audit_events (actor_id, entity_type, entity_id, action, after_data)
  values (
    auth.uid(), 'responsable_request', p_request_id::text,
    case when p_decision = 'approved' then 'request_approved' else 'request_rejected' end,
    jsonb_build_object('user_id', v_req.user_id, 'ceb_id', v_ceb_id, 'reason', v_reason)
  );

  insert into public.notifications (user_id, kind, message, entity_type, entity_id)
  values (
    v_req.user_id,
    'responsable_request_status',
    case when p_decision = 'approved'
      then 'Votre compte Responsable de CEB a été approuvé et activé. Vous pouvez accéder à votre tableau de bord.'
      else 'Votre demande de compte Responsable de CEB a été refusée : ' || v_reason
    end,
    'responsable_request', p_request_id::text
  );

  return v_req;
end;
$$;

revoke all on function public.review_responsable_request(bigint, text, bigint, text) from public, anon;
grant execute on function public.review_responsable_request(bigint, text, bigint, text) to authenticated;

-- Vérification publique minimale du statut d'approbation d'un responsable de CEB (pour pop-up à la connexion)
create or replace function public.check_responsable_approval_status(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_req public.ceb_responsable_requests;
  v_ceb_name text := '';
begin
  if v_email = '' or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    return jsonb_build_object('status', 'none');
  end if;

  select r.* into v_req
  from public.ceb_responsable_requests r
  join public.staff_profiles sp on sp.user_id = r.user_id
  where lower(sp.email) = v_email
    and sp.role = 'responsable_ceb'
  order by r.created_at desc
  limit 1;

  if not found then
    return jsonb_build_object('status', 'none');
  end if;

  if v_req.requested_ceb_id is not null then
    select nom into v_ceb_name from public.ceb where id = v_req.requested_ceb_id;
  end if;

  return jsonb_build_object(
    'status', v_req.status,
    'ceb_name', coalesce(v_ceb_name, '')
  );
end;
$$;

revoke all on function public.check_responsable_approval_status(text) from public;
grant execute on function public.check_responsable_approval_status(text) to anon, authenticated;

-- Création / renouvellement / activation de clé liée à un responsable et une CEB
drop function if exists public.create_ceb_invitation(bigint, text, text, text, integer, timestamptz, uuid);
create or replace function public.create_ceb_invitation(
  p_ceb_id bigint,
  p_code_hash text,
  p_target_email text,
  p_assignment_role text,
  p_max_uses integer,
  p_expires_at timestamptz,
  p_created_by uuid,
  p_target_user_id uuid default null,
  p_request_id bigint default null,
  p_renewed_from_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitation public.ceb_invitations;
  v_email text := nullif(lower(trim(coalesce(p_target_email, ''))), '');
begin
  if p_code_hash !~ '^[0-9a-f]{64}$'
    or p_assignment_role not in ('principal', 'adjoint')
    or p_max_uses not between 1 and 25
    or p_expires_at <= now()
    or p_expires_at > now() + interval '90 days'
  then
    raise exception 'Paramètres de la clé d’accès invalides.';
  end if;

  if not exists (
    select 1 from public.staff_profiles
    where user_id = p_created_by and role = 'admin' and status = 'active'
  ) then
    raise exception 'Accès administrateur requis.';
  end if;

  if not exists (select 1 from public.ceb where id = p_ceb_id and is_active) then
    raise exception 'La CEB sélectionnée n’est pas active.';
  end if;

  if p_target_user_id is not null and v_email is null then
    select lower(email) into v_email from auth.users where id = p_target_user_id;
  end if;

  if p_renewed_from_id is not null then
    update public.ceb_invitations
    set revoked_at = coalesce(revoked_at, now())
    where id = p_renewed_from_id;
  end if;

  insert into public.ceb_invitations (
    ceb_id, code_hash, target_email, target_user_id, request_id, renewed_from_id,
    assignment_role, max_uses, expires_at, created_by
  )
  values (
    p_ceb_id, p_code_hash, v_email, p_target_user_id, p_request_id, p_renewed_from_id,
    p_assignment_role, p_max_uses, p_expires_at, p_created_by
  )
  returning * into v_invitation;

  insert into public.audit_events (actor_id, entity_type, entity_id, action, after_data)
  values (
    p_created_by, 'ceb_invitation', v_invitation.id::text,
    case when p_renewed_from_id is not null then 'access_key_renewed' else 'access_key_created' end,
    jsonb_build_object(
      'ceb_id', p_ceb_id,
      'target_user_id', p_target_user_id,
      'target_email', v_email,
      'assignment_role', p_assignment_role,
      'max_uses', p_max_uses,
      'expires_at', p_expires_at
    )
  );

  return v_invitation.id;
end;
$$;

revoke all on function public.create_ceb_invitation(bigint, text, text, text, integer, timestamptz, uuid, uuid, bigint, uuid) from public, anon, authenticated;
grant execute on function public.create_ceb_invitation(bigint, text, text, text, integer, timestamptz, uuid, uuid, bigint, uuid) to service_role;

-- Activation de la clé par un responsable (pending ou pelerin), avec contrôle mono-CEB
create or replace function public.redeem_ceb_invitation(
  p_code_hash text,
  p_user_id uuid,
  p_email text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitation public.ceb_invitations;
  v_email text;
  v_confirmed_at timestamptz;
  v_profile public.staff_profiles;
  v_other_cebs integer;
begin
  if p_code_hash !~ '^[0-9a-f]{64}$' or p_user_id is null then
    raise exception 'Clé d’accès invalide.';
  end if;

  select lower(email), email_confirmed_at into v_email, v_confirmed_at
  from auth.users where id = p_user_id;
  if not found or lower(coalesce(p_email, '')) <> v_email then
    raise exception 'Compte utilisateur invalide.';
  end if;

  select * into v_invitation from public.ceb_invitations
  where code_hash = p_code_hash for update;
  if not found
    or v_invitation.revoked_at is not null
    or v_invitation.expires_at <= now()
    or v_invitation.use_count >= v_invitation.max_uses
  then
    raise exception 'Clé d’accès invalide, expirée, révoquée ou déjà utilisée.';
  end if;

  if v_invitation.target_user_id is not null and v_invitation.target_user_id <> p_user_id then
    raise exception 'Cette clé d’accès est réservée à un autre compte responsable.';
  end if;
  if v_invitation.target_email is not null and lower(v_invitation.target_email) <> v_email then
    raise exception 'Cette clé d’accès est réservée à une autre adresse e-mail.';
  end if;
  if not exists (select 1 from public.ceb where id = v_invitation.ceb_id and is_active) then
    raise exception 'La CEB associée à cette clé n’est plus active.';
  end if;

  select * into v_profile from public.staff_profiles where user_id = p_user_id for update;
  if not found
    or v_profile.role not in ('pelerin', 'responsable_ceb')
    or v_profile.status = 'disabled'
  then
    raise exception 'Votre compte n’est pas éligible à l’activation par clé.';
  end if;

  -- Un responsable ne peut gérer qu'une seule CEB sauf autorisation explicite (allow_multi_ceb)
  select count(*) into v_other_cebs
  from public.ceb_responsables
  where user_id = p_user_id
    and ceb_id <> v_invitation.ceb_id
    and status = 'active'
    and not allow_multi_ceb;
  if v_other_cebs > 0 then
    raise exception 'Ce compte gère déjà une autre CEB. Contactez l’administrateur pour une autorisation multi-CEB.';
  end if;

  if exists (
    select 1 from public.ceb_invitation_uses
    where invitation_id = v_invitation.id and user_id = p_user_id
  ) then
    raise exception 'Cette clé a déjà été utilisée par ce compte.';
  end if;

  insert into public.ceb_responsables (ceb_id, user_id, assignment_role, assigned_by, can_validate_registrations)
  values (v_invitation.ceb_id, p_user_id, v_invitation.assignment_role, v_invitation.created_by, true)
  on conflict (ceb_id, user_id) do update
    set assignment_role = excluded.assignment_role,
        status = 'active',
        assigned_by = excluded.assigned_by,
        can_validate_registrations = true,
        created_at = now();

  update public.staff_profiles
  set role = 'responsable_ceb', parish_id = null, status = 'active', updated_at = now()
  where user_id = p_user_id;

  update public.ceb_responsable_requests
  set status = 'approved',
      requested_ceb_id = v_invitation.ceb_id,
      reviewed_by = coalesce(reviewed_by, v_invitation.created_by),
      reviewed_at = coalesce(reviewed_at, now()),
      updated_at = now()
  where user_id = p_user_id and status = 'pending';

  insert into public.ceb_invitation_uses (invitation_id, user_id, ceb_id)
  values (v_invitation.id, p_user_id, v_invitation.ceb_id);
  update public.ceb_invitations set use_count = use_count + 1 where id = v_invitation.id;

  insert into public.audit_events (actor_id, entity_type, entity_id, action, after_data)
  values (p_user_id, 'ceb_assignment', v_invitation.ceb_id::text, 'access_key_redeemed',
    jsonb_build_object('role', v_invitation.assignment_role, 'invitation_id', v_invitation.id));
  insert into public.ceb_invitation_attempts (user_id, succeeded)
  values (p_user_id, true);
  insert into public.notifications (user_id, kind, message, entity_type, entity_id)
  values (p_user_id, 'ceb_assignment', 'Votre clé d’accès a été validée. Votre espace Responsable CEB est maintenant actif.',
    'ceb', v_invitation.ceb_id::text);

  return v_invitation.ceb_id;
end;
$$;

revoke all on function public.redeem_ceb_invitation(text, uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_ceb_invitation(text, uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- 4. INSCRIPTIONS : CAMPAGNE OUVERTE OBLIGATOIRE (aucune ouverte par défaut)
-- ----------------------------------------------------------------------------
drop policy if exists authenticated_submit_own_pending on public.pilgrims;
create policy authenticated_submit_own_pending on public.pilgrims
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and statut in ('en_attente', 'soumis')
    and (
      dpay is null
      or (
        dpay ->> 'status' = 'pend'
        and dpay ->> 'mode' in ('wave', 'orange_money')
        and coalesce(dpay ->> 'amount', '') ~ '^[1-9][0-9]{0,8}$'
        and length(coalesce(dpay ->> 'ref', '')) between 6 and 40
      )
    )
    and exists (
      select 1 from public.staff_profiles sp
      where sp.user_id = (select auth.uid())
        and sp.role in ('admin', 'paroisse', 'responsable_ceb', 'pelerin')
        and sp.status = 'active'
    )
    and exists (
      select 1 from public.ceb c
      where c.id = public.pilgrims.ceb_id
        and c.parish_id = public.pilgrims.parish_id
        and c.is_active
    )
    and exists (
      select 1
      from public.pilgrimage_campaigns pc
      where pc.id = public.pilgrims.campaign_id
        and pc.pel = public.pilgrims.pel
        and pc.edition_year = public.pilgrims.ed
        and pc.status = 'ouvert'
        and (pc.registration_start is null or now() >= pc.registration_start)
        and (pc.registration_end is null or now() <= pc.registration_end)
    )
  );

-- ----------------------------------------------------------------------------
-- 5. PAIEMENTS WAVE / ORANGE MONEY & VALIDATION PAR LE RESPONSABLE DE CEB
-- ----------------------------------------------------------------------------
create or replace function public.declare_pilgrim_payment(
  p_code text,
  p_mode text,
  p_ref text,
  p_payer text,
  p_amount integer,
  p_number_id integer default 0,
  p_number text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pilgrim public.pilgrims;
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  if p_mode not in ('wave', 'orange_money') then
    raise exception 'Choisissez Wave ou Orange Money.';
  end if;
  if length(trim(coalesce(p_ref, ''))) not between 6 and 40 then
    raise exception 'Référence de transaction Wave/Orange Money invalide (6 à 40 caractères).';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Montant invalide.';
  end if;

  select * into v_pilgrim from public.pilgrims
  where code = p_code and user_id = auth.uid() for update;
  if not found then
    raise exception 'Inscription introuvable.';
  end if;
  if v_pilgrim.statut in ('valide', 'validee', 'annule', 'annulee', 'refuse') then
    raise exception 'Cette inscription ne permet plus de déclarer un paiement.';
  end if;

  update public.pilgrims
  set paiement = p_mode,
      dpay = jsonb_build_object(
        'mode', p_mode,
        'ref', trim(p_ref),
        'payer', trim(coalesce(p_payer, '')),
        'amount', p_amount,
        'numberId', coalesce(p_number_id, 0),
        'number', trim(coalesce(p_number, '')),
        'date', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'status', 'pend'
      )
  where code = p_code;

  insert into public.notifications (user_id, kind, message, entity_type, entity_id)
  select cr.user_id, 'payment_declared',
    'Nouveau paiement ' || upper(p_mode) || ' déclaré par ' || v_pilgrim.prenom || ' ' || v_pilgrim.nom || '.',
    'pilgrim', p_code
  from public.ceb_responsables cr
  where cr.ceb_id = v_pilgrim.ceb_id and cr.status = 'active';
end;
$$;

revoke all on function public.declare_pilgrim_payment(text, text, text, text, integer, integer, text) from public, anon;
grant execute on function public.declare_pilgrim_payment(text, text, text, text, integer, integer, text) to authenticated;

-- Le responsable de CEB (pour sa CEB uniquement) ou l'admin confirme ou rejette le paiement Wave/OM
create or replace function public.review_payment_declaration(
  p_code text,
  p_decision text,
  p_reason text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pilgrim public.pilgrims;
  v_declaration jsonb;
  v_is_admin boolean := private.is_admin();
  v_can_ceb boolean;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  select * into v_pilgrim from public.pilgrims where code = p_code for update;
  if not found or v_pilgrim.dpay is null then
    raise exception 'Déclaration de paiement introuvable.';
  end if;

  v_declaration := v_pilgrim.dpay;
  v_can_ceb := private.can_access_ceb(v_pilgrim.ceb_id);

  if not v_is_admin and not v_can_ceb then
    raise exception 'Vous ne pouvez gérer que les paiements de votre CEB.';
  end if;

  if p_decision = 'verifie_ceb' then
    if v_declaration ->> 'status' <> 'pend' then
      raise exception 'Cette déclaration a déjà été traitée.';
    end if;
  elsif p_decision in ('ok', 'rej') then
    if v_declaration ->> 'status' not in ('pend', 'verifie_ceb') then
      raise exception 'Cette déclaration de paiement a déjà été confirmée ou rejetée.';
    end if;
    if p_decision = 'rej' and length(coalesce(v_reason, '')) < 4 then
      raise exception 'Indiquez le motif du rejet du paiement.';
    end if;
    if p_decision = 'ok' and (
      coalesce(v_declaration ->> 'amount', '') !~ '^[1-9][0-9]{0,8}$'
      or v_declaration ->> 'mode' not in ('wave', 'orange_money')
      or length(coalesce(v_declaration ->> 'ref', '')) not between 6 and 40
    ) then
      raise exception 'La déclaration de paiement contient des données invalides.';
    end if;
  else
    raise exception 'Décision de paiement invalide.';
  end if;

  update public.pilgrims
  set dpay = v_declaration || jsonb_build_object(
    'status', p_decision,
    'reason', coalesce(v_reason, ''),
    'reviewedAt', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'reviewedBy', auth.uid()::text
  )
  where code = p_code;

  if p_decision = 'ok' then
    insert into public.payments (
      code, paid_at, type, montant, mode, ref, note, nid, auto, verif, ann, by_user, vby
    )
    values (
      p_code,
      now(),
      'inscription',
      (v_declaration ->> 'amount')::integer,
      v_declaration ->> 'mode',
      coalesce(v_declaration ->> 'ref', ''),
      'Paiement ' || upper(v_declaration ->> 'mode') || ' confirmé après réception.',
      case
        when coalesce(v_declaration ->> 'numberId', '') ~ '^[0-9]{1,4}$'
          then (v_declaration ->> 'numberId')::integer
        else 0
      end,
      false, true, false, auth.uid()::text, auth.uid()::text
    )
    on conflict (code, paid_at, montant, mode, ref) do nothing;
  end if;

  if v_pilgrim.user_id is not null then
    insert into public.notifications (user_id, kind, message, entity_type, entity_id)
    values (
      v_pilgrim.user_id,
      'payment_status',
      case p_decision
        when 'ok' then 'Votre paiement ' || upper(v_declaration ->> 'mode') || ' a été confirmé par votre responsable CEB.'
        when 'verifie_ceb' then 'Votre paiement est en cours de vérification.'
        else 'Votre paiement a été rejeté : ' || coalesce(v_reason, '')
      end,
      'pilgrim', p_code
    );
  end if;
end;
$$;

revoke all on function public.review_payment_declaration(text, text, text) from public, anon;
grant execute on function public.review_payment_declaration(text, text, text) to authenticated;

-- Le responsable de CEB valide l'inscription après réception du paiement Wave/OM (ou la rejette / demande correction)
create or replace function public.transition_pilgrim_status(
  p_code text,
  p_status text,
  p_motif text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pilgrim public.pilgrims;
  v_is_admin boolean := private.is_admin();
  v_can_ceb boolean;
  v_can_validate boolean := false;
  v_due bigint := 0;
  v_paid bigint := 0;
  v_reason text := nullif(trim(coalesce(p_motif, '')), '');
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  select * into v_pilgrim from public.pilgrims where code = p_code for update;
  if not found then raise exception 'Inscription introuvable.'; end if;

  v_can_ceb := private.can_access_ceb(v_pilgrim.ceb_id);
  select coalesce(bool_or(can_validate_registrations), false) into v_can_validate
  from public.ceb_responsables
  where user_id = auth.uid() and ceb_id = v_pilgrim.ceb_id and status = 'active';

  if p_status = 'annule' then
    if not v_is_admin and not (
      v_pilgrim.user_id = auth.uid()
      and v_pilgrim.statut in ('soumis', 'a_corriger', 'en_attente')
    ) then
      raise exception 'Annulation non autorisée.';
    end if;
  elsif p_status in ('a_corriger', 'verifie_ceb') then
    if (not v_is_admin and not v_can_ceb)
      or v_pilgrim.statut not in ('soumis', 'a_corriger', 'en_attente')
    then
      raise exception 'Ce dossier ne relève pas de votre CEB ou son statut ne permet pas cette action.';
    end if;
    if p_status = 'a_corriger' and length(coalesce(v_reason, '')) < 5 then
      raise exception 'Indiquez les corrections attendues.';
    end if;
  elsif p_status in ('valide', 'refuse') then
    if not v_is_admin and not (v_can_ceb and v_can_validate) then
      raise exception 'Vous n’avez pas l’autorisation de valider ou rejeter cette inscription.';
    end if;
    if p_status = 'refuse' and length(coalesce(v_reason, '')) < 4 then
      raise exception 'Indiquez le motif du rejet.';
    end if;
    if p_status = 'valide' then
      -- Vérifier le montant dû selon les options cochées par le pèlerin (campagne prioritaire, sinon edition_settings)
      if v_pilgrim.campaign_id is not null then
        select coalesce(tar_badge, 0) + coalesce(tar_transport, 0)
          + case when coalesce(v_pilgrim.heb, false) then coalesce(tar_hebergement, 0) else 0 end
          + case when coalesce(v_pilgrim.repas, false) then coalesce(tar_repas, 0) else 0 end
        into v_due from public.pilgrimage_campaigns
        where id = v_pilgrim.campaign_id;
      else
        select coalesce(tar_badge, 0) + coalesce(tar_transport, 0)
          + case when coalesce(v_pilgrim.heb, false) then coalesce(tar_hebergement, 0) else 0 end
          + case when coalesce(v_pilgrim.repas, false) then coalesce(tar_repas, 0) else 0 end
        into v_due from public.edition_settings
        where pel = v_pilgrim.pel and ed = v_pilgrim.ed;
      end if;

      select coalesce(sum(montant), 0) into v_paid from public.payments
      where code = p_code and verif and not ann and rev_id is null;

      -- Si un tarif est défini (> 0), exiger la confirmation préalable du paiement reçu
      if coalesce(v_due, 0) > 0 and coalesce(v_paid, 0) < v_due then
        raise exception 'Paiement insuffisant ou non confirmé en caisse (reçu : % FCFA, attendu : % FCFA). Confirmez d’abord la réception Wave/Orange Money.', coalesce(v_paid, 0), coalesce(v_due, 0);
      end if;
      -- Même si le tarif est à 0, si une déclaration de paiement est en attente non confirmée, bloquer la validation
      if v_pilgrim.dpay is not null and v_pilgrim.dpay ->> 'status' = 'pend' then
        raise exception 'Confirmez d’abord la réception du paiement déclaré avant de valider l’inscription.';
      end if;
    end if;
  else
    raise exception 'Transition de statut invalide.';
  end if;

  update public.pilgrims
  set statut = p_status, motif = coalesce(v_reason, '')
  where code = p_code;

  if v_pilgrim.user_id is not null then
    insert into public.notifications (user_id, kind, message, entity_type, entity_id)
    values (
      v_pilgrim.user_id,
      'registration_status',
      case p_status
        when 'a_corriger' then 'Votre dossier doit être corrigé : ' || coalesce(v_reason, '')
        when 'verifie_ceb' then 'Votre dossier a été vérifié par votre responsable CEB.'
        when 'valide' then 'Votre inscription au pèlerinage a été validée.'
        when 'refuse' then 'Votre inscription n’a pas été retenue : ' || coalesce(v_reason, '')
        else 'Votre inscription a été annulée.'
      end,
      'pilgrim', p_code
    );
  end if;
end;
$$;

revoke all on function public.transition_pilgrim_status(text, text, text) from public, anon;
grant execute on function public.transition_pilgrim_status(text, text, text) to authenticated;

-- Modification contrôlée d'un pèlerin par le responsable de sa CEB
create or replace function public.update_pilgrim_by_ceb(p_code text, p_fields jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pilgrim public.pilgrims;
  v_key text;
  v_allowed text[] := array[
    'nom', 'prenom', 'dob', 'tel', 'wa', 'loc', 'email',
    'groupe', 'transport', 'heb', 'repas', 'mob', 'allerg', 'trait',
    'cu', 'culien', 'cutel', 'cu2', 'piece', 'piecen'
  ];
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  if jsonb_typeof(p_fields) <> 'object' or p_fields = '{}'::jsonb then
    raise exception 'Aucune modification fournie.';
  end if;
  for v_key in select jsonb_object_keys(p_fields) loop
    if not v_key = any(v_allowed) then
      raise exception 'Champ non autorisé pour modification : %', v_key;
    end if;
  end loop;

  select * into v_pilgrim from public.pilgrims where code = p_code for update;
  if not found then raise exception 'Inscription introuvable.'; end if;

  if not private.is_admin() and not private.can_access_ceb(v_pilgrim.ceb_id) then
    raise exception 'Vous ne pouvez modifier que les pèlerins de votre CEB.';
  end if;

  update public.pilgrims set
    nom = coalesce(p_fields ->> 'nom', nom),
    prenom = coalesce(p_fields ->> 'prenom', prenom),
    dob = coalesce(nullif(p_fields ->> 'dob', '')::date, dob),
    tel = coalesce(p_fields ->> 'tel', tel),
    wa = coalesce(p_fields ->> 'wa', wa),
    loc = coalesce(p_fields ->> 'loc', loc),
    email = coalesce(p_fields ->> 'email', email),
    groupe = coalesce(p_fields ->> 'groupe', groupe),
    transport = coalesce(p_fields ->> 'transport', transport),
    heb = coalesce(nullif(p_fields ->> 'heb', '')::boolean, heb),
    repas = coalesce(nullif(p_fields ->> 'repas', '')::boolean, repas),
    mob = coalesce(nullif(p_fields ->> 'mob', '')::boolean, mob),
    allerg = coalesce(p_fields ->> 'allerg', allerg),
    trait = coalesce(p_fields ->> 'trait', trait),
    cu = coalesce(p_fields ->> 'cu', cu),
    culien = coalesce(p_fields ->> 'culien', culien),
    cutel = coalesce(p_fields ->> 'cutel', cutel),
    cu2 = coalesce(p_fields ->> 'cu2', cu2),
    piece = coalesce(p_fields ->> 'piece', piece),
    piecen = coalesce(p_fields ->> 'piecen', piecen)
  where code = p_code;

  insert into public.audit_events (actor_id, entity_type, entity_id, action, after_data)
  values (auth.uid(), 'pilgrim', p_code, 'ceb_updated_fields', p_fields);
end;
$$;

revoke all on function public.update_pilgrim_by_ceb(text, jsonb) from public, anon;
grant execute on function public.update_pilgrim_by_ceb(text, jsonb) to authenticated;

-- Audit automatique des campagnes
create or replace function private.audit_campaign_changes()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.audit_events (actor_id, entity_type, entity_id, action, before_data, after_data)
  values (
    auth.uid(),
    'campaign',
    new.id::text,
    case when tg_op = 'INSERT' then 'campaign_created'
         when old.status is distinct from new.status then 'campaign_status_' || new.status
         else 'campaign_updated' end,
    case when tg_op = 'INSERT' then null else jsonb_build_object('title', old.title, 'status', old.status) end,
    jsonb_build_object('title', new.title, 'status', new.status, 'edition_year', new.edition_year)
  );
  return new;
end;
$$;

drop trigger if exists audit_campaign_changes on public.pilgrimage_campaigns;
create trigger audit_campaign_changes
  after insert or update on public.pilgrimage_campaigns
  for each row execute function private.audit_campaign_changes();

commit;

notify pgrst, 'reload schema';

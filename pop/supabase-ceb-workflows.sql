-- CEB assignments, invitations and registration/payment workflow.
-- Run after supabase.sql, supabase-security.sql and supabase-auth-secure-roles.sql.
-- Additive migration: legacy CEB text and registration/payment rows are retained.

begin;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- Seed the static parish directory used by the React application without
-- overwriting parish names already maintained in Supabase.
insert into public.parishes (id, doyenne, nom, localite, region, diocese, is_external) values
  (1, 'Ziguinchor', 'Cathédrale Saint Antoine de Padoue', 'Escale', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (2, 'Ziguinchor', 'Notre-Dame des Pauvres', 'Tilène', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (3, 'Ziguinchor', 'Saint Benoît', 'Néma', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (4, 'Ziguinchor', 'Notre-Dame de l’Annonciation', 'Niaguis', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (5, 'Ziguinchor', 'Conversion Saint Paul', 'Mandina', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (6, 'Ziguinchor', 'Saint Thomas d’Aquin', 'Kénia', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (7, 'Ziguinchor', 'Saint Joseph', 'Djifanghor', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (8, 'Bignona', 'Notre-Dame de Lourdes', 'Bignona', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (9, 'Bignona', 'Saint François d’Assise', 'Elana', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (10, 'Bignona', 'Sainte Thérèse de l’Enfant Jésus', 'Balandine', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (11, 'Bignona', 'Saint Martin de Porès', 'Diouloulou', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (12, 'Bignona', 'Notre-Dame de la Joie', 'Kafountine', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (13, 'Bignona', 'Saint Joseph Ouvrier', 'Coubalan', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (14, 'Bignona', 'Saint Joseph', 'Soutou', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (15, 'Bignona', 'Sainte Trinité', 'Kadiamor', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (16, 'Bignona', 'Sainte Thérèse de l’Enfant Jésus', 'Affiniam', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (17, 'Bignona', 'Sainte Anne', 'Thionck-Essyl', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (18, 'Oussouye', 'Sainte Thérèse de l’Enfant Jésus', 'Oussouye', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (19, 'Oussouye', 'Sacré-Cœur', 'Mlomp', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (20, 'Oussouye', 'Saint Joseph Calasanz', 'Diembering', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (21, 'Oussouye', 'Saint Joseph', 'Niomoune', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (22, 'Oussouye', 'Notre-Dame du Très Saint Rosaire', 'Youtou', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (23, 'Oussouye', 'Saint Jean Baptiste', 'Cabrousse', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (24, 'Oussouye', 'Saint Yves et Sainte Claire', 'Elinkine', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (25, 'Oussouye', 'Saint Laurent', 'Eyoune', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (26, 'Oussouye', 'Sainte Famille', 'Diakène', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (27, 'Brin', 'Notre-Dame de la Chandeleur', 'Brin', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (28, 'Brin', 'Marie-Reine du Monde', 'Nyassia', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (29, 'Brin', 'Saint Augustin', 'Lyndiane', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (30, 'Brin', 'Les Saints Martyrs de l’Ouganda', 'Colobane', 'Ziguinchor', 'Diocèse de Ziguinchor', false),
  (31, 'Brin', 'Bon Pasteur', 'Enampore', 'Ziguinchor', 'Diocèse de Ziguinchor', false)
on conflict (id) do nothing;

alter table public.ceb add column if not exists is_active boolean not null default true;
alter table public.ceb add column if not exists created_at timestamptz not null default now();
alter table public.pilgrims add column if not exists ceb_id bigint references public.ceb(id) on delete set null;
create index if not exists idx_pilgrims_ceb_id on public.pilgrims (ceb_id);

-- Backfill only unambiguous exact parish/name matches; leave the rest for review.
with candidate_matches as (
  select p.code, c.id as ceb_id,
         count(*) over (partition by p.code) as match_count
  from public.pilgrims p
  join public.ceb c
    on c.parish_id = p.parish_id
   and lower(trim(c.nom)) = lower(trim(p.ceb))
  where p.ceb_id is null and nullif(trim(p.ceb), '') is not null
), unique_matches as (
  select code, ceb_id from candidate_matches where match_count = 1
)
update public.pilgrims p
set ceb_id = m.ceb_id
from unique_matches m
where p.code = m.code;

alter table public.pilgrims drop constraint if exists pilgrims_statut_check;
alter table public.pilgrims
  add constraint pilgrims_statut_check check (
    statut in (
      'en_attente', 'validee', 'annulee',
      'brouillon', 'soumis', 'a_corriger', 'verifie_ceb',
      'valide', 'refuse', 'annule'
    )
  );

alter table public.staff_profiles drop constraint if exists staff_profiles_role_check;
alter table public.staff_profiles drop constraint if exists staff_profiles_role_parish_check;
alter table public.staff_profiles
  add constraint staff_profiles_role_check
    check (role in ('admin', 'paroisse', 'pelerin', 'responsable_ceb')),
  add constraint staff_profiles_role_parish_check
    check (
      (role = 'paroisse' and parish_id is not null)
      or (role in ('admin', 'pelerin', 'responsable_ceb') and parish_id is null)
    );

create table if not exists public.ceb_responsables (
  id bigserial primary key,
  ceb_id bigint not null references public.ceb(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  assignment_role text not null default 'adjoint'
    check (assignment_role in ('principal', 'adjoint')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (ceb_id, user_id)
);
create unique index if not exists idx_ceb_one_active_principal
  on public.ceb_responsables (ceb_id)
  where assignment_role = 'principal' and status = 'active';
create index if not exists idx_ceb_responsables_user on public.ceb_responsables (user_id, status);

drop policy if exists staff_profiles_admin_insert on public.staff_profiles;
create policy staff_profiles_admin_insert on public.staff_profiles
  for insert to authenticated
  with check (
    private.is_admin()
    and (
      role <> 'responsable_ceb'
      or exists (
        select 1 from public.ceb_responsables cr
        where cr.user_id = staff_profiles.user_id and cr.status = 'active'
      )
    )
  );
drop policy if exists staff_profiles_admin_update on public.staff_profiles;
create policy staff_profiles_admin_update on public.staff_profiles
  for update to authenticated
  using (private.is_admin())
  with check (
    private.is_admin()
    and (
      role <> 'responsable_ceb'
      or exists (
        select 1 from public.ceb_responsables cr
        where cr.user_id = staff_profiles.user_id and cr.status = 'active'
      )
    )
  );

create or replace function private.disable_ceb_assignments_for_inactive_profile()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'responsable_ceb'
    and (new.role <> 'responsable_ceb' or new.status <> 'active')
  then
    update public.ceb_responsables set status = 'disabled'
    where user_id = new.user_id and status = 'active';
  end if;
  return new;
end;
$$;
drop trigger if exists disable_ceb_assignments_for_inactive_profile on public.staff_profiles;
create trigger disable_ceb_assignments_for_inactive_profile
  after update of role, status on public.staff_profiles
  for each row execute function private.disable_ceb_assignments_for_inactive_profile();

create or replace function private.audit_staff_profile_access()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role is distinct from new.role
    or old.status is distinct from new.status
    or old.parish_id is distinct from new.parish_id
  then
    insert into public.audit_events (actor_id, entity_type, entity_id, action, before_data, after_data)
    values (
      auth.uid(),
      'staff_profile',
      new.user_id::text,
      'access_changed',
      jsonb_build_object('role', old.role, 'status', old.status, 'parish_id', old.parish_id),
      jsonb_build_object('role', new.role, 'status', new.status, 'parish_id', new.parish_id)
    );
  end if;
  return new;
end;
$$;
drop trigger if exists audit_staff_profile_access on public.staff_profiles;
create trigger audit_staff_profile_access
  after update of role, status, parish_id on public.staff_profiles
  for each row execute function private.audit_staff_profile_access();

create table if not exists public.ceb_invitations (
  id uuid primary key default gen_random_uuid(),
  ceb_id bigint not null references public.ceb(id) on delete restrict,
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  target_email text,
  assignment_role text not null default 'adjoint'
    check (assignment_role in ('principal', 'adjoint')),
  max_uses integer not null default 1 check (max_uses between 1 and 25),
  use_count integer not null default 0 check (use_count >= 0 and use_count <= max_uses),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists idx_ceb_invitations_ceb on public.ceb_invitations (ceb_id, created_at desc);

create table if not exists public.ceb_invitation_uses (
  id bigserial primary key,
  invitation_id uuid not null references public.ceb_invitations(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  ceb_id bigint not null references public.ceb(id) on delete restrict,
  used_at timestamptz not null default now(),
  unique (invitation_id, user_id)
);

create table if not exists public.ceb_invitation_attempts (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now(),
  succeeded boolean not null default false
);
create index if not exists idx_ceb_invitation_attempts_recent
  on public.ceb_invitation_attempts (user_id, attempted_at desc);

create table if not exists public.audit_events (
  id bigserial primary key,
  actor_id uuid references auth.users(id) on delete set null,
  entity_type text not null,
  entity_id text not null,
  action text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_events_entity on public.audit_events (entity_type, entity_id, created_at desc);

create table if not exists public.notifications (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  message text not null,
  entity_type text,
  entity_id text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists idx_notifications_user_unread
  on public.notifications (user_id, created_at desc) where read_at is null;

create or replace function private.audit_ceb_changes()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.audit_events (actor_id, entity_type, entity_id, action, before_data, after_data)
  values (
    auth.uid(),
    'ceb',
    new.id::text,
    case when tg_op = 'INSERT' then 'ceb_created' else 'ceb_updated' end,
    case when tg_op = 'INSERT' then null else jsonb_build_object('nom', old.nom, 'parish_id', old.parish_id, 'is_active', old.is_active) end,
    case when tg_op = 'DELETE' then null else jsonb_build_object('nom', new.nom, 'parish_id', new.parish_id, 'is_active', new.is_active) end
  );
  return new;
end;
$$;
drop trigger if exists audit_ceb_changes on public.ceb;
create trigger audit_ceb_changes
  after insert or update on public.ceb
  for each row execute function private.audit_ceb_changes();

create or replace function private.audit_payment_changes()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.audit_events (actor_id, entity_type, entity_id, action, before_data, after_data)
  values (
    auth.uid(),
    'payment',
    new.id::text,
    case when tg_op = 'INSERT' then 'payment_created' else 'payment_updated' end,
    case when tg_op = 'INSERT' then null else jsonb_build_object('code', old.code, 'montant', old.montant, 'verif', old.verif, 'ann', old.ann, 'rev_id', old.rev_id) end,
    case when tg_op = 'DELETE' then null else jsonb_build_object('code', new.code, 'montant', new.montant, 'verif', new.verif, 'ann', new.ann, 'rev_id', new.rev_id) end
  );
  return new;
end;
$$;
drop trigger if exists audit_payment_changes on public.payments;
create trigger audit_payment_changes
  after insert or update on public.payments
  for each row execute function private.audit_payment_changes();
revoke delete on public.payments from authenticated;

create or replace function private.is_staff()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid()
      and role in ('admin', 'paroisse', 'responsable_ceb')
      and status = 'active'
  );
$$;

create or replace function private.can_access_ceb(target_ceb_id bigint)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_admin() or exists (
    select 1
    from public.ceb_responsables cr
    join public.staff_profiles sp on sp.user_id = cr.user_id
    where cr.ceb_id = target_ceb_id
      and cr.user_id = auth.uid()
      and cr.status = 'active'
      and sp.role = 'responsable_ceb'
      and sp.status = 'active'
  );
$$;

create or replace function private.can_access_pilgrim(target_code text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.pilgrims p
    where p.code = target_code
      and (
        private.can_access_parish(p.parish_id)
        or private.can_access_ceb(p.ceb_id)
      )
  );
$$;

revoke all on function private.is_staff() from public, anon, authenticated;
revoke all on function private.can_access_ceb(bigint) from public, anon, authenticated;
revoke all on function private.can_access_pilgrim(text) from public, anon, authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.can_access_ceb(bigint) to authenticated;
grant execute on function private.can_access_pilgrim(text) to authenticated;

-- CEB directory is visible to registrants, but only administrators can change it.
drop policy if exists staff_read_ceb on public.ceb;
drop policy if exists ceb_active_directory_read on public.ceb;
create policy ceb_active_directory_read on public.ceb
  for select to authenticated using (is_active);

-- Users can read their own assignment; only admins can inspect the complete list.
alter table public.ceb_responsables enable row level security;
revoke all on public.ceb_responsables from public, anon, authenticated;
grant select on public.ceb_responsables to authenticated;
drop policy if exists ceb_responsables_read_self_or_admin on public.ceb_responsables;
create policy ceb_responsables_read_self_or_admin on public.ceb_responsables
  for select to authenticated
  using (user_id = auth.uid() or private.is_admin());

alter table public.ceb_invitations enable row level security;
revoke all on public.ceb_invitations from public, anon, authenticated;
grant select on public.ceb_invitations to authenticated;
drop policy if exists ceb_invitations_admin_read on public.ceb_invitations;
create policy ceb_invitations_admin_read on public.ceb_invitations
  for select to authenticated using (private.is_admin());

alter table public.ceb_invitation_uses enable row level security;
revoke all on public.ceb_invitation_uses from public, anon, authenticated;
grant select on public.ceb_invitation_uses to authenticated;
drop policy if exists ceb_invitation_uses_admin_read on public.ceb_invitation_uses;
create policy ceb_invitation_uses_admin_read on public.ceb_invitation_uses
  for select to authenticated using (private.is_admin());

alter table public.ceb_invitation_attempts enable row level security;
revoke all on public.ceb_invitation_attempts from public, anon, authenticated;

alter table public.audit_events enable row level security;
revoke all on public.audit_events from public, anon, authenticated;
grant select on public.audit_events to authenticated;
drop policy if exists audit_events_admin_read on public.audit_events;
create policy audit_events_admin_read on public.audit_events
  for select to authenticated using (private.is_admin());
drop policy if exists audit_events_assigned_ceb_read on public.audit_events;
create policy audit_events_assigned_ceb_read on public.audit_events
  for select to authenticated
  using (entity_type = 'pilgrim' and private.can_access_pilgrim(entity_id));

alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
drop policy if exists notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications
  for select to authenticated using (user_id = auth.uid());
drop policy if exists notifications_mark_own_read on public.notifications;
create policy notifications_mark_own_read on public.notifications
  for update to authenticated using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- A pilgrim can submit their own pending record only into an active CEB
-- belonging to the selected parish and the currently published edition.
revoke insert on public.pilgrims from anon;
drop policy if exists public_submit_pending_pilgrims on public.pilgrims;
drop policy if exists public_submit_pending_pilgrims_auth on public.pilgrims;
drop policy if exists authenticated_submit_own_pending on public.pilgrims;
drop policy if exists staff_insert_parish_pilgrims on public.pilgrims;
create policy authenticated_submit_own_pending on public.pilgrims
  for insert to authenticated
  with check (
    user_id = auth.uid()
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
      where sp.user_id = auth.uid()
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
      from public.pelerinages_config pc
      join public.edition_settings es on es.pel = pc.pub_pel and es.ed = pc.pub_ed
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
drop policy if exists pilgrims_admin_insert on public.pilgrims;
create policy pilgrims_admin_insert on public.pilgrims
  for insert to authenticated with check (private.is_admin());

drop policy if exists assigned_ceb_read_pilgrims on public.pilgrims;
create policy assigned_ceb_read_pilgrims on public.pilgrims
  for select to authenticated using (private.can_access_ceb(ceb_id));
drop policy if exists staff_update_parish_pilgrims on public.pilgrims;
drop policy if exists pilgrims_admin_update on public.pilgrims;
create policy pilgrims_admin_update on public.pilgrims
  for update to authenticated using (private.is_admin()) with check (private.is_admin());

-- CEB managers can only review dossiers through transition RPCs, never direct DML.
drop policy if exists staff_insert_parish_payments on public.payments;
drop policy if exists staff_update_parish_payments on public.payments;
drop policy if exists payments_admin_manage on public.payments;
create policy payments_admin_manage on public.payments
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

create or replace function private.audit_pilgrim_workflow()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.statut is distinct from new.statut then
    insert into public.audit_events (actor_id, entity_type, entity_id, action, before_data, after_data)
    values (auth.uid(), 'pilgrim', new.code, 'status_changed',
      jsonb_build_object('statut', old.statut, 'motif', old.motif),
      jsonb_build_object('statut', new.statut, 'motif', new.motif));
  end if;
  if old.dpay is distinct from new.dpay then
    insert into public.audit_events (actor_id, entity_type, entity_id, action, before_data, after_data)
    values (auth.uid(), 'pilgrim', new.code, 'payment_declaration_changed', old.dpay, new.dpay);
  end if;
  return new;
end;
$$;
drop trigger if exists audit_pilgrim_workflow on public.pilgrims;
create trigger audit_pilgrim_workflow
  after update of statut, motif, dpay on public.pilgrims
  for each row execute function private.audit_pilgrim_workflow();

create or replace function public.transition_pilgrim_status(
  p_code text,
  p_status text,
  p_motif text default ''
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_pilgrim public.pilgrims;
  v_is_admin boolean := private.is_admin();
  v_due bigint;
  v_paid bigint;
  v_reason text := nullif(trim(coalesce(p_motif, '')), '');
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  select * into v_pilgrim from public.pilgrims where code = p_code for update;
  if not found then raise exception 'Inscription introuvable.'; end if;

  if p_status = 'annule' then
    if not v_is_admin and not (
      v_pilgrim.user_id = auth.uid()
      and v_pilgrim.statut in ('soumis', 'a_corriger', 'en_attente')
    ) then
      raise exception 'Annulation non autorisée.';
    end if;
  elsif p_status in ('a_corriger', 'verifie_ceb') then
    if not private.can_access_ceb(v_pilgrim.ceb_id)
      or v_pilgrim.statut not in ('soumis', 'a_corriger', 'en_attente')
    then
      raise exception 'Ce dossier ne relève pas de votre CEB ou son statut ne permet pas cette action.';
    end if;
    if p_status = 'a_corriger' and length(coalesce(v_reason, '')) < 5 then
      raise exception 'Indiquez les corrections attendues.';
    end if;
  elsif p_status in ('valide', 'refuse') then
    if not v_is_admin or v_pilgrim.statut <> 'verifie_ceb' then
      raise exception 'Seul un administrateur peut prendre la décision finale après vérification CEB.';
    end if;
    if p_status = 'valide' then
      select coalesce(tar_badge, 0) + coalesce(tar_transport, 0)
        + coalesce(tar_hebergement, 0) + coalesce(tar_repas, 0)
      into v_due from public.edition_settings
      where pel = v_pilgrim.pel and ed = v_pilgrim.ed;
      select coalesce(sum(montant), 0) into v_paid from public.payments
      where code = p_code and verif and not ann and rev_id is null;
      if coalesce(v_due, 0) > 0 and coalesce(v_paid, 0) < v_due then
        raise exception 'Le solde du pèlerin n’est pas réglé.';
      end if;
    end if;
  else
    raise exception 'Transition de statut invalide.';
  end if;

  update public.pilgrims
  set statut = p_status, motif = coalesce(v_reason, '')
  where code = p_code;

  if p_status = 'verifie_ceb' then
    insert into public.notifications (user_id, kind, message, entity_type, entity_id)
    select sp.user_id, 'registration_review',
      'Un dossier vérifié par la CEB attend votre décision finale.',
      'pilgrim', p_code
    from public.staff_profiles sp where sp.role = 'admin' and sp.status = 'active';
  elsif p_status in ('a_corriger', 'valide', 'refuse', 'annule') then
    if v_pilgrim.user_id is not null then
      insert into public.notifications (user_id, kind, message, entity_type, entity_id)
      values (v_pilgrim.user_id, 'registration_status',
        case p_status
          when 'a_corriger' then 'Votre dossier doit être corrigé : ' || coalesce(v_reason, '')
          when 'valide' then 'Votre inscription a été validée.'
          when 'refuse' then 'Votre inscription n’a pas été validée : ' || coalesce(v_reason, '')
          else 'Votre inscription a été annulée.'
        end,
        'pilgrim', p_code);
    end if;
  end if;
end;
$$;
revoke all on function public.transition_pilgrim_status(text, text, text) from public, anon;
grant execute on function public.transition_pilgrim_status(text, text, text) to authenticated;

create or replace function public.submit_pilgrim_correction(p_code text, p_fields jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_pilgrim public.pilgrims;
  v_key text;
  v_allowed text[] := array[
    'nom', 'prenom', 'dob', 'tel', 'wa', 'loc', 'email', 'ceb_id', 'ceb',
    'groupe', 'transport', 'heb', 'repas', 'mob', 'allerg', 'trait',
    'cu', 'cutel', 'cu2', 'piece', 'piecen'
  ];
  v_ceb_id bigint;
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  if jsonb_typeof(p_fields) <> 'object' or p_fields = '{}'::jsonb then
    raise exception 'Aucune correction reçue.';
  end if;
  for v_key in select jsonb_object_keys(p_fields) loop
    if not v_key = any(v_allowed) then raise exception 'Champ de correction interdit.'; end if;
  end loop;

  select * into v_pilgrim from public.pilgrims
  where code = p_code and user_id = auth.uid() for update;
  if not found or v_pilgrim.statut <> 'a_corriger' then
    raise exception 'Ce dossier n’est pas ouvert à la correction.';
  end if;

  v_ceb_id := coalesce(nullif(p_fields ->> 'ceb_id', '')::bigint, v_pilgrim.ceb_id);
  if not exists (
    select 1 from public.ceb c
    where c.id = v_ceb_id and c.parish_id = v_pilgrim.parish_id and c.is_active
  ) then
    raise exception 'Choisissez une CEB active de votre paroisse.';
  end if;

  update public.pilgrims set
    nom = coalesce(p_fields ->> 'nom', nom),
    prenom = coalesce(p_fields ->> 'prenom', prenom),
    dob = coalesce(nullif(p_fields ->> 'dob', '')::date, dob),
    tel = coalesce(p_fields ->> 'tel', tel),
    wa = coalesce(p_fields ->> 'wa', wa),
    loc = coalesce(p_fields ->> 'loc', loc),
    email = coalesce(p_fields ->> 'email', email),
    ceb_id = v_ceb_id,
    ceb = coalesce(p_fields ->> 'ceb', ceb),
    groupe = coalesce(p_fields ->> 'groupe', groupe),
    transport = coalesce(p_fields ->> 'transport', transport),
    heb = coalesce(nullif(p_fields ->> 'heb', '')::boolean, heb),
    repas = coalesce(nullif(p_fields ->> 'repas', '')::boolean, repas),
    mob = coalesce(nullif(p_fields ->> 'mob', '')::boolean, mob),
    allerg = coalesce(p_fields ->> 'allerg', allerg),
    trait = coalesce(p_fields ->> 'trait', trait),
    cu = coalesce(p_fields ->> 'cu', cu),
    cutel = coalesce(p_fields ->> 'cutel', cutel),
    cu2 = coalesce(p_fields ->> 'cu2', cu2),
    piece = coalesce(p_fields ->> 'piece', piece),
    piecen = coalesce(p_fields ->> 'piecen', piecen),
    statut = 'soumis',
    motif = ''
  where code = p_code;

  insert into public.notifications (user_id, kind, message, entity_type, entity_id)
  select cr.user_id, 'registration_resubmitted',
    'Le pèlerin a transmis les corrections demandées.',
    'pilgrim', p_code
  from public.ceb_responsables cr
  where cr.ceb_id = v_ceb_id and cr.status = 'active';
end;
$$;
revoke all on function public.submit_pilgrim_correction(text, jsonb) from public, anon;
grant execute on function public.submit_pilgrim_correction(text, jsonb) to authenticated;

create or replace function public.review_payment_declaration(
  p_code text,
  p_decision text,
  p_reason text default ''
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_pilgrim public.pilgrims;
  v_declaration jsonb;
  v_is_admin boolean := private.is_admin();
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  select * into v_pilgrim from public.pilgrims where code = p_code for update;
  if not found or v_pilgrim.dpay is null then raise exception 'Déclaration de paiement introuvable.'; end if;
  v_declaration := v_pilgrim.dpay;

  if p_decision = 'verifie_ceb' then
    if v_is_admin
      or not private.can_access_ceb(v_pilgrim.ceb_id)
      or v_declaration ->> 'status' <> 'pend'
    then raise exception 'Vérification CEB non autorisée ou déjà effectuée.'; end if;
  elsif p_decision in ('ok', 'rej') then
    if not v_is_admin or v_declaration ->> 'status' not in ('pend', 'verifie_ceb') then
      raise exception 'Seul un administrateur peut confirmer ou rejeter ce paiement.';
    end if;
    if p_decision = 'rej' and length(coalesce(v_reason, '')) < 4 then
      raise exception 'Indiquez le motif du rejet.';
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

  update public.pilgrims set dpay = v_declaration || jsonb_build_object(
    'status', p_decision,
    'reason', coalesce(v_reason, '')
  ) where code = p_code;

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
      'Paiement déclaré et confirmé par un administrateur.',
      case
        when coalesce(v_declaration ->> 'numberId', '') ~ '^[0-9]{1,4}$'
          then (v_declaration ->> 'numberId')::integer
        else 0
      end,
      false, true, false, auth.uid()::text, auth.uid()::text
    )
    on conflict (code, paid_at, montant, mode, ref) do nothing;
  end if;

  if p_decision = 'verifie_ceb' then
    insert into public.notifications (user_id, kind, message, entity_type, entity_id)
    select sp.user_id, 'payment_review',
      'Une déclaration de paiement a été vérifiée par la CEB.',
      'pilgrim', p_code
    from public.staff_profiles sp where sp.role = 'admin' and sp.status = 'active';
  elsif v_pilgrim.user_id is not null then
    insert into public.notifications (user_id, kind, message, entity_type, entity_id)
    values (v_pilgrim.user_id, 'payment_status',
      case p_decision
        when 'ok' then 'Votre paiement a été confirmé.'
        else 'Votre paiement a été rejeté : ' || coalesce(v_reason, '')
      end,
      'pilgrim', p_code);
  end if;
end;
$$;
revoke all on function public.review_payment_declaration(text, text, text) from public, anon;
grant execute on function public.review_payment_declaration(text, text, text) to authenticated;

create or replace function public.create_ceb_invitation(
  p_ceb_id bigint,
  p_code_hash text,
  p_target_email text,
  p_assignment_role text,
  p_max_uses integer,
  p_expires_at timestamptz,
  p_created_by uuid
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation public.ceb_invitations;
begin
  if p_code_hash !~ '^[0-9a-f]{64}$'
    or p_assignment_role not in ('principal', 'adjoint')
    or p_max_uses not between 1 and 25
    or p_expires_at <= now()
    or p_expires_at > now() + interval '30 days'
  then raise exception 'Paramètres d’invitation invalides.'; end if;

  if not exists (
    select 1 from public.staff_profiles
    where user_id = p_created_by and role = 'admin' and status = 'active'
  ) then raise exception 'Accès administrateur requis.'; end if;
  if not exists (select 1 from public.ceb where id = p_ceb_id and is_active) then
    raise exception 'La CEB sélectionnée n’est pas active.';
  end if;
  if p_assignment_role = 'principal' and p_max_uses <> 1 then
    raise exception 'Une invitation de responsable principal ne peut être utilisée qu’une fois.';
  end if;
  if p_assignment_role = 'principal' and exists (
    select 1 from public.ceb_responsables
    where ceb_id = p_ceb_id and assignment_role = 'principal' and status = 'active'
  ) then raise exception 'Cette CEB possède déjà un responsable principal.'; end if;

  insert into public.ceb_invitations (
    ceb_id, code_hash, target_email, assignment_role, max_uses, expires_at, created_by
  )
  values (
    p_ceb_id, p_code_hash, nullif(lower(trim(coalesce(p_target_email, ''))), ''),
    p_assignment_role, p_max_uses, p_expires_at, p_created_by
  )
  returning * into v_invitation;

  insert into public.audit_events (actor_id, entity_type, entity_id, action, after_data)
  values (p_created_by, 'ceb_invitation', v_invitation.id::text, 'invitation_created',
    jsonb_build_object(
      'ceb_id', p_ceb_id,
      'assignment_role', p_assignment_role,
      'max_uses', p_max_uses,
      'expires_at', p_expires_at,
      'target_email', nullif(lower(trim(coalesce(p_target_email, ''))), '')
    ));
  return v_invitation.id;
end;
$$;
revoke all on function public.create_ceb_invitation(bigint, text, text, text, integer, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.create_ceb_invitation(bigint, text, text, text, integer, timestamptz, uuid)
  to service_role;

create or replace function public.redeem_ceb_invitation(
  p_code_hash text,
  p_user_id uuid,
  p_email text
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation public.ceb_invitations;
  v_email text;
  v_confirmed_at timestamptz;
  v_profile public.staff_profiles;
begin
  if p_code_hash !~ '^[0-9a-f]{64}$' or p_user_id is null then
    raise exception 'Invitation invalide.';
  end if;

  select lower(email), email_confirmed_at into v_email, v_confirmed_at
  from auth.users where id = p_user_id;
  if not found or v_confirmed_at is null or lower(coalesce(p_email, '')) <> v_email then
    raise exception 'Une adresse e-mail vérifiée est requise.';
  end if;

  select * into v_invitation from public.ceb_invitations
  where code_hash = p_code_hash for update;
  if not found
    or v_invitation.revoked_at is not null
    or v_invitation.expires_at <= now()
    or v_invitation.use_count >= v_invitation.max_uses
  then raise exception 'Invitation invalide, expirée ou déjà utilisée.'; end if;
  if v_invitation.target_email is not null and lower(v_invitation.target_email) <> v_email then
    raise exception 'Cette invitation est réservée à une autre adresse e-mail.';
  end if;
  if not exists (select 1 from public.ceb where id = v_invitation.ceb_id and is_active) then
    raise exception 'La CEB associée à cette invitation n’est plus active.';
  end if;

  select * into v_profile from public.staff_profiles where user_id = p_user_id for update;
  if not found or v_profile.status <> 'active'
    or v_profile.role not in ('pelerin', 'responsable_ceb')
  then raise exception 'Un compte pèlerin actif est requis pour accepter cette invitation.'; end if;

  if exists (
    select 1 from public.ceb_invitation_uses
    where invitation_id = v_invitation.id and user_id = p_user_id
  ) then raise exception 'Cette invitation a déjà été utilisée par ce compte.'; end if;
  if exists (
    select 1 from public.ceb_responsables
    where ceb_id = v_invitation.ceb_id and user_id = p_user_id and status = 'active'
  ) then raise exception 'Ce compte est déjà affecté à cette CEB.'; end if;

  insert into public.ceb_responsables (ceb_id, user_id, assignment_role, assigned_by)
  values (v_invitation.ceb_id, p_user_id, v_invitation.assignment_role, v_invitation.created_by)
  on conflict (ceb_id, user_id) do update
    set assignment_role = excluded.assignment_role,
        status = 'active',
        assigned_by = excluded.assigned_by,
        created_at = now();

  update public.staff_profiles
  set role = 'responsable_ceb', parish_id = null, status = 'active', updated_at = now()
  where user_id = p_user_id;
  insert into public.ceb_invitation_uses (invitation_id, user_id, ceb_id)
  values (v_invitation.id, p_user_id, v_invitation.ceb_id);
  update public.ceb_invitations set use_count = use_count + 1 where id = v_invitation.id;

  insert into public.audit_events (actor_id, entity_type, entity_id, action, after_data)
  values (p_user_id, 'ceb_assignment', v_invitation.ceb_id::text, 'invitation_redeemed',
    jsonb_build_object('role', v_invitation.assignment_role, 'invitation_id', v_invitation.id));
  insert into public.ceb_invitation_attempts (user_id, succeeded)
  values (p_user_id, true);
  insert into public.notifications (user_id, kind, message, entity_type, entity_id)
  values (p_user_id, 'ceb_assignment', 'Votre compte est maintenant responsable de la CEB invitante.',
    'ceb', v_invitation.ceb_id::text);
  return v_invitation.ceb_id;
end;
$$;
revoke all on function public.redeem_ceb_invitation(text, uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_ceb_invitation(text, uuid, text) to service_role;

create or replace function public.revoke_ceb_invitation(p_invitation_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation public.ceb_invitations;
begin
  if not private.is_admin() then raise exception 'Accès administrateur requis.'; end if;
  update public.ceb_invitations set revoked_at = now()
  where id = p_invitation_id and revoked_at is null
  returning * into v_invitation;
  if not found then raise exception 'Invitation introuvable ou déjà révoquée.'; end if;
  insert into public.audit_events (actor_id, entity_type, entity_id, action)
  values (auth.uid(), 'ceb_invitation', v_invitation.id::text, 'invitation_revoked');
end;
$$;
revoke all on function public.revoke_ceb_invitation(uuid) from public, anon;
grant execute on function public.revoke_ceb_invitation(uuid) to authenticated;

create or replace function public.revoke_ceb_assignment(p_assignment_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_assignment public.ceb_responsables;
  v_remaining integer;
begin
  if not private.is_admin() then raise exception 'Accès administrateur requis.'; end if;
  update public.ceb_responsables set status = 'disabled'
  where id = p_assignment_id and status = 'active'
  returning * into v_assignment;
  if not found then raise exception 'Affectation introuvable ou déjà désactivée.'; end if;

  select count(*) into v_remaining from public.ceb_responsables
  where user_id = v_assignment.user_id and status = 'active';
  if v_remaining = 0 then
    update public.staff_profiles set role = 'pelerin', parish_id = null, updated_at = now()
    where user_id = v_assignment.user_id and role = 'responsable_ceb';
  end if;
  insert into public.audit_events (actor_id, entity_type, entity_id, action, before_data)
  values (auth.uid(), 'ceb_assignment', v_assignment.id::text, 'assignment_revoked',
    jsonb_build_object('user_id', v_assignment.user_id, 'ceb_id', v_assignment.ceb_id));
  insert into public.notifications (user_id, kind, message, entity_type, entity_id)
  values (
    v_assignment.user_id, 'ceb_assignment', 'Votre affectation à cette CEB a été retirée.',
    'ceb', v_assignment.ceb_id::text
  );
end;
$$;
revoke all on function public.revoke_ceb_assignment(bigint) from public, anon;
grant execute on function public.revoke_ceb_assignment(bigint) to authenticated;

grant all on public.ceb_responsables, public.ceb_invitations,
  public.ceb_invitation_uses, public.ceb_invitation_attempts,
  public.audit_events, public.notifications to service_role;
grant usage, select on sequence public.ceb_responsables_id_seq,
  public.ceb_invitation_uses_id_seq, public.ceb_invitation_attempts_id_seq,
  public.audit_events_id_seq, public.notifications_id_seq to service_role;

commit;

-- ============================================================================
-- RÉINITIALISATION COMPLÈTE POUR TESTS (À EXÉCUTER DANS SUPABASE SQL EDITOR)
-- ============================================================================
-- ATTENTION : Ce script vide toutes les données de test (comptes, profils,
-- demandes, CEB, campagnes, inscriptions, paiements, notifications, audits)
-- tout en conservant le répertoire des 31 paroisses (public.parishes).
-- ============================================================================

begin;

-- 1. Vider les tables applicatives (en cascade, remise à zéro des IDs)
truncate table
  public.payments,
  public.pilgrims,
  public.ceb_invitation_attempts,
  public.ceb_invitation_uses,
  public.ceb_invitations,
  public.ceb_responsables,
  public.ceb_responsable_requests,
  public.pilgrimage_campaigns,
  public.notifications,
  public.audit_events,
  public.audit_log,
  public.staff_profiles,
  public.ceb,
  public.accounts
restart identity cascade;

-- 2. Supprimer tous les comptes utilisateurs Supabase Auth pour repartir à zéro
delete from auth.users;

-- 3. Conserver la configuration de sécurité de base
insert into public.auth_settings (id, allow_self_admin)
values (1, false)
on conflict (id) do update set allow_self_admin = false, updated_at = now();

commit;

notify pgrst, 'reload schema';

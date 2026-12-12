-- Schéma PostgreSQL / Supabase pour Pèlerinages Digital
-- Exécutez ce script dans l'éditeur SQL de votre projet Supabase.

create table if not exists public.parishes (
  id integer primary key,
  doyenne text not null default '—',
  nom text not null,
  localite text not null,
  region text not null default 'Ziguinchor',
  diocese text not null default 'Diocèse de Ziguinchor',
  is_external boolean not null default false
);

create table if not exists public.ceb (
  id bigserial primary key,
  parish_id integer references public.parishes(id) on delete cascade,
  nom text not null,
  unique (parish_id, nom)
);

create table if not exists public.pelerinages_config (
  id integer primary key default 1 check (id = 1),
  pub_pel text not null default 'POPENGUINE',
  pub_ed integer not null default 2026,
  vmode text not null default 'auto' check (vmode in ('auto', 'manual')),
  photo_req boolean not null default true,
  site_url text not null default '',
  open_p jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

create table if not exists public.edition_settings (
  pel text not null,
  ed integer not null,
  dates text not null default '',
  theme text not null default '',
  win_on boolean not null default false,
  win_start date,
  win_end date,
  tar_badge integer not null default 0,
  tar_transport integer not null default 0,
  tar_hebergement integer not null default 0,
  tar_repas integer not null default 0,
  primary key (pel, ed)
);

create table if not exists public.payment_slots (
  id integer primary key check (id between 1 and 4),
  op text not null check (op in ('orange_money', 'wave')),
  slot integer not null check (slot in (1, 2)),
  num text not null default '',
  label text not null default '',
  cap integer not null default 0,
  manual boolean not null default false,
  designated boolean not null default false
);

create table if not exists public.pilgrims (
  code text primary key,
  pel text not null check (pel in ('POPENGUINE', 'JMJ', 'TEMENTO', 'ENFANTS')),
  ed integer not null,
  nom text not null,
  prenom text not null,
  sexe text not null default '',
  dob date not null,
  tel text not null,
  wa text not null default '',
  loc text not null default '',
  email text not null default '',
  parish_id integer not null default 0,
  ceb text not null default '',
  groupe text not null default '',
  transport text not null default 'bus' check (transport in ('bus', 'bateau')),
  heb boolean not null default false,
  repas boolean not null default false,
  mob boolean not null default false,
  enf boolean not null default false,
  allerg text not null default '',
  trait text not null default '',
  cu text not null default '',
  culien text not null default '',
  cutel text not null default '',
  cu2 text not null default '',
  piece text not null default '',
  piecen text not null default '',
  geo jsonb,
  tut jsonb,
  photo text,
  paiement text not null default 'especes',
  dpay jsonb,
  statut text not null default 'en_attente' check (statut in ('en_attente', 'validee', 'annulee')),
  motif text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_pilgrims_pel_ed on public.pilgrims (pel, ed);
create index if not exists idx_pilgrims_parish on public.pilgrims (parish_id);
create index if not exists idx_pilgrims_tel on public.pilgrims (tel);
create unique index if not exists idx_pilgrims_dedup on public.pilgrims (pel, ed, nom, prenom, dob, tel);

create table if not exists public.payments (
  id bigserial primary key,
  code text not null references public.pilgrims(code) on delete cascade,
  paid_at timestamptz not null default now(),
  type text not null default 'inscription',
  montant integer not null,
  mode text not null,
  ref text not null default '',
  note text not null default '',
  nid integer not null default 0,
  auto boolean not null default false,
  verif boolean not null default false,
  ann boolean not null default false,
  rev_id bigint,
  by_user text not null default '',
  vby text not null default '',
  unique (code, paid_at, montant, mode, ref)
);

create index if not exists idx_payments_code on public.payments (code);

create table if not exists public.accounts (
  id text primary key,
  login text not null unique,
  nom text not null,
  role text not null check (role in ('admin', 'paroisse')),
  parish_id integer,
  salt text not null,
  hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  by_user text not null,
  action text not null,
  details text not null default ''
);

-- RLS : activez Row Level Security et adaptez selon votre stratégie Supabase Auth.
-- Pour démarrer rapidement avec la clé anon (usage interne avant Auth), vous pouvez
-- activer RLS et ajouter vos politiques ciblées par rôle / paroisse.
alter table public.parishes enable row level security;
alter table public.ceb enable row level security;
alter table public.pelerinages_config enable row level security;
alter table public.edition_settings enable row level security;
alter table public.payment_slots enable row level security;
alter table public.pilgrims enable row level security;
alter table public.payments enable row level security;
alter table public.accounts enable row level security;
alter table public.audit_log enable row level security;

-- Exemple de politiques permissives de démarrage (À RESTREINDRE en production avec Supabase Auth) :
-- create policy "anon_all_pilgrims" on public.pilgrims for all using (true) with check (true);
-- create policy "anon_all_payments" on public.payments for all using (true) with check (true);
-- create policy "anon_all_config" on public.pelerinages_config for all using (true) with check (true);
-- create policy "anon_all_editions" on public.edition_settings for all using (true) with check (true);

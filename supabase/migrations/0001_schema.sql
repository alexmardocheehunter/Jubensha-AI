-- ============================================================================
-- Jubensha IA — 0001 : schéma de base (section 21 de la spec)
-- Compatible PostgreSQL 15+ (Supabase) et PGlite (runtime local).
-- gen_random_uuid() est natif depuis PostgreSQL 13 : pgcrypto n'est pas requis.
-- ============================================================================

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Profils
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  role text not null default 'player' check (role in ('player', 'admin')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Enquêtes et versions
-- ---------------------------------------------------------------------------
create table public.stories (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  summary text not null,
  location text not null default '',
  cover_path text,
  duration_min int not null,
  min_players int not null check (min_players >= 4),
  max_players int not null check (max_players <= 8 and max_players >= min_players),
  difficulty int not null check (difficulty between 1 and 3),
  access text not null default 'free' check (access in ('free', 'paid')),
  is_active boolean not null default false,
  current_version_id uuid,
  created_at timestamptz not null default now()
);

-- Les versions publiées sont immuables (contenu figé, vérité incluse).
create table private.story_versions (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories on delete restrict,
  version int not null,
  schema_version int not null,
  content jsonb not null,
  content_hash text not null,
  published_at timestamptz not null default now(),
  unique (story_id, version)
);

-- Tables de lecture dérivées de content à la publication
create table public.story_characters_public (
  story_version_id uuid not null references private.story_versions on delete cascade,
  character_id text not null,
  name text not null,
  short_name text not null default '',
  role text not null default '',
  public_text text not null,
  art jsonb,
  art_path text,
  primary key (story_version_id, character_id)
);

create table private.story_characters_private (
  story_version_id uuid not null references private.story_versions on delete cascade,
  character_id text not null,
  secret text not null,
  objective text,
  relations jsonb not null default '{}'::jsonb,
  allow_duplicate boolean not null default false,
  primary key (story_version_id, character_id)
);

create table private.story_clues (
  story_version_id uuid not null references private.story_versions on delete cascade,
  clue_id text not null,
  title text not null,
  body text not null,
  scope jsonb not null,
  unlock jsonb not null,
  sort_order int not null,
  primary key (story_version_id, clue_id)
);

-- ---------------------------------------------------------------------------
-- Parties
-- ---------------------------------------------------------------------------
create table public.games (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  story_version_id uuid not null references private.story_versions,
  host_user_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '12 hours',
  is_active boolean not null default true, -- passé à false par le moteur à completed/cancelled/expiration
  ai_cost_estimate numeric(10, 4) not null default 0
);

-- Unicité du code de salle parmi les parties actives (un prédicat avec now() est refusé par Postgres).
create unique index games_active_code on public.games (code) where is_active;
create index games_story_version on public.games (story_version_id);

create table public.game_state (
  game_id uuid primary key references public.games on delete cascade,
  status text not null default 'waiting'
    check (status in ('waiting', 'ready', 'in_progress', 'paused', 'voting', 'revealing', 'completed', 'cancelled')),
  step_id text,
  phase_ends_at timestamptz,
  step_started_at timestamptz,
  started_at timestamptz,
  paused_at timestamptz,
  reveal_index int not null default 0,
  revision bigint not null default 0,
  last_seq bigint not null default 0,
  flags jsonb not null default '{"host_actions":[],"fired_events":[]}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.game_players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games on delete cascade,
  user_id uuid references auth.users on delete set null,
  pseudo text not null check (char_length(pseudo) between 2 and 20),
  is_host boolean not null default false,
  is_playing boolean not null default true,
  role_read_at timestamptz,
  joined_at timestamptz not null default now(),
  unique (game_id, user_id)
);
create unique index game_players_unique_pseudo on public.game_players (game_id, lower(pseudo));
create index game_players_user on public.game_players (user_id);

create table private.player_secrets (
  game_player_id uuid primary key references public.game_players on delete cascade,
  rejoin_code_hash text not null,
  rejoin_attempts int not null default 0
);

create table private.player_roles (
  game_id uuid not null references public.games on delete cascade,
  game_player_id uuid primary key references public.game_players on delete cascade,
  character_id text not null,
  allow_duplicate boolean not null default false
);
create unique index player_roles_unique_character
  on private.player_roles (game_id, character_id) where not allow_duplicate;

-- ---------------------------------------------------------------------------
-- Journal d'événements (source de vérité du temps réel)
-- ---------------------------------------------------------------------------
create table public.game_events (
  game_id uuid not null references public.games on delete cascade,
  seq bigint not null,
  type text not null,
  visibility text not null check (visibility in ('public', 'private')),
  target_player_id uuid references public.game_players on delete cascade,
  public_payload jsonb not null default '{}'::jsonb,
  revision bigint not null,
  client_action_id uuid,
  created_at timestamptz not null default now(),
  primary key (game_id, seq),
  unique (game_id, client_action_id)
);
create index game_events_target on public.game_events (target_player_id) where target_player_id is not null;

-- ---------------------------------------------------------------------------
-- Indices découverts, votes, résultats, IA
-- ---------------------------------------------------------------------------
create table public.player_discoveries (
  game_id uuid not null references public.games on delete cascade,
  game_player_id uuid references public.game_players on delete cascade, -- null = découvert par le groupe
  clue_id text not null,
  discovered_at timestamptz not null default now(),
  unique nulls not distinct (game_id, game_player_id, clue_id)
);

create table public.votes (
  game_id uuid not null references public.games on delete cascade,
  round int not null default 1,
  voter_player_id uuid not null references public.game_players on delete cascade,
  accused_character_id text not null,
  created_at timestamptz not null default now(),
  primary key (game_id, round, voter_player_id) -- un seul vote par scrutin
);

create table public.game_results (
  game_id uuid primary key references public.games on delete cascade,
  correct_count int not null,
  total_players int not null,
  duration_sec int not null,
  titles jsonb not null default '[]'::jsonb, -- [{pseudo, title_id, label}]
  completed_at timestamptz not null default now()
);

create table public.ai_interactions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games on delete cascade,
  game_player_id uuid references public.game_players on delete set null,
  step_id text,
  question text not null,
  reply jsonb not null,
  safety_status text not null,
  model_id text not null,
  input_tokens int,
  output_tokens int,
  cost_estimate numeric(10, 6),
  latency_ms int,
  created_at timestamptz not null default now()
);
create index ai_interactions_game on public.ai_interactions (game_id);
create index ai_interactions_player on public.ai_interactions (game_player_id);

create table private.ai_interactions_raw (
  interaction_id uuid primary key references public.ai_interactions on delete cascade,
  context jsonb not null,
  raw_output text
);

-- Table vide au MVP (section 8) pour brancher un paiement mobile plus tard.
create table public.game_entitlements (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games on delete cascade,
  provider text not null,
  reference text,
  created_at timestamptz not null default now()
);

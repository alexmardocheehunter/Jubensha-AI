-- ============================================================================
-- Jubensha IA — shims locaux (PGlite) pour auth, realtime et rôles Supabase.
-- Ce fichier n'est PAS une migration Supabase : il n'existe QUE pour le
-- runtime local sans Docker. Sur Supabase hébergé, ces objets sont fournis
-- par la plateforme (auth.users, auth.uid(), auth.jwt(), realtime.messages,
-- realtime.send, rôles anon/authenticated/service_role).
-- ============================================================================

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- auth
-- ---------------------------------------------------------------------------
create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  is_anonymous boolean not null default true,
  created_at timestamptz not null default now(),
  raw_app_meta_data jsonb not null default '{}'::jsonb
);

create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;

create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(
    coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      auth.jwt() ->> 'sub'
    ),
    ''
  )::uuid;
$$;

create or replace function auth.role() returns text
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    auth.jwt() ->> 'role',
    current_user
  );
$$;

-- ---------------------------------------------------------------------------
-- realtime (journal local ; le runtime local pousse les événements via SSE)
-- ---------------------------------------------------------------------------
create schema if not exists realtime;

create table if not exists realtime.messages (
  id bigserial primary key,
  topic text not null,
  extension text not null default 'broadcast',
  event text,
  payload jsonb,
  private boolean not null default true,
  inserted_at timestamptz not null default now()
);
alter table realtime.messages enable row level security;

create or replace function realtime.topic() returns text
language sql stable as $$
  select nullif(current_setting('realtime.topic', true), '');
$$;

create or replace function realtime.send(
  payload jsonb,
  event text,
  topic text,
  private boolean default true
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into realtime.messages (topic, extension, event, payload, private)
  values (topic, 'broadcast', event, payload, private);
end;
$$;

grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
grant execute on function auth.jwt() to authenticated, anon;
grant execute on function auth.role() to authenticated, anon;
grant usage on schema realtime to authenticated;
grant select on realtime.messages to authenticated;
grant insert on realtime.messages to authenticated;
grant usage, select on sequence realtime.messages_id_seq to authenticated;
grant execute on function realtime.topic() to authenticated;
grant execute on function realtime.send(jsonb, text, text, boolean) to authenticated;

-- Le propriétaire des tables (rôle courant du runtime local) joue le rôle de service_role.

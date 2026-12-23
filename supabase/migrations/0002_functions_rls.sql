-- ============================================================================
-- Jubensha IA — 0002 : fonctions security definer, RLS et droits (sections 15-16-21)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Fonctions d'aide (security definer, search_path vide)
-- ---------------------------------------------------------------------------
create or replace function private.is_game_member(g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.game_players
    where game_id = g and user_id = (select auth.uid())
  );
$$;

create or replace function private.owns_game_player(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.game_players
    where id = p and user_id = (select auth.uid())
  );
$$;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

create or replace function private.current_player_id(g uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.game_players
  where game_id = g and user_id = (select auth.uid())
  limit 1;
$$;

create or replace function private.can_read_story_version(v uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.story_versions sv
    join public.stories s on s.id = sv.story_id
    where sv.id = v and (s.is_active or private.is_admin())
  ) or exists (
    select 1 from public.games g
    where g.story_version_id = v and private.is_game_member(g.id)
  );
$$;

-- Mon personnage, mon secret, mon objectif, mes relations (jamais ceux d'un autre).
create or replace function private.get_my_role(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'game_player_id', gp.id,
    'pseudo', gp.pseudo,
    'character_id', sc.character_id,
    'character', jsonb_build_object(
      'id', sc.character_id,
      'name', sc.name,
      'short_name', sc.short_name,
      'role', sc.role,
      'public_text', sc.public_text,
      'art', sc.art
    ),
    'secret', sp.secret,
    'objective', sp.objective,
    'relations', sp.relations,
    'allow_duplicate', sp.allow_duplicate
  )
  from public.game_players gp
  join public.games gm on gm.id = gp.game_id
  join private.player_roles pr on pr.game_player_id = gp.id and pr.game_id = gm.id
  join public.story_characters_public sc
    on sc.story_version_id = gm.story_version_id and sc.character_id = pr.character_id
  join private.story_characters_private sp
    on sp.story_version_id = gm.story_version_id and sp.character_id = pr.character_id
  where gp.game_id = g and gp.user_id = (select auth.uid())
  limit 1;
$$;

-- Indices publics publiés + mes découvertes personnelles (jamais celles des autres).
create or replace function private.get_my_clues(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'clue_id', c.clue_id,
        'title', c.title,
        'body', c.body,
        'audience', case when pd.game_player_id is null then 'public' else 'personal' end,
        'scope_label', case when pd.game_player_id is null then 'Pour tous' else 'Rien que toi' end,
        'discovered_at', pd.discovered_at
      )
      order by pd.discovered_at, c.sort_order
    ),
    '[]'::jsonb
  )
  from public.player_discoveries pd
  join public.games gm on gm.id = pd.game_id
  join private.story_clues c
    on c.story_version_id = gm.story_version_id and c.clue_id = pd.clue_id
  where pd.game_id = g
    and private.is_game_member(g)
    and (pd.game_player_id is null or private.owns_game_player(pd.game_player_id));
$$;

-- Vérité et secrets de tous : uniquement en phase revealing ou completed, pour un membre.
create or replace function private.get_reveal(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when not private.is_game_member(g) then null
    when (select status from public.game_state where game_id = g) not in ('revealing', 'completed') then null
    else jsonb_build_object(
      'truth', (
        select sv.content -> 'truth'
        from public.games gm
        join private.story_versions sv on sv.id = gm.story_version_id
        where gm.id = g
      ),
      'secrets', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'character_id', sp.character_id,
            'name', sc.name,
            'secret', sp.secret
          )
          order by sc.character_id
        )
        from private.story_characters_private sp
        join public.story_characters_public sc
          on sc.story_version_id = sp.story_version_id and sc.character_id = sp.character_id
        where sp.story_version_id = (select story_version_id from public.games where id = g)
      ), '[]'::jsonb)
    )
  end;
$$;

-- Décompte des votes (utilisé côté serveur ; renvoie null avant la phase de révélation).
create or replace function private.tally_votes(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when (select status from public.game_state where game_id = g) in ('revealing', 'completed') then (
      select jsonb_build_object(
        'total', coalesce(sum(t.cnt), 0),
        'by_character', coalesce(jsonb_object_agg(t.accused_character_id, t.cnt), '{}'::jsonb)
      )
      from (
        select accused_character_id, count(*)::int as cnt
        from public.votes
        where game_id = g
        group by accused_character_id
      ) t
    )
    else null
  end;
$$;

-- ---------------------------------------------------------------------------
-- RLS : activée sur toutes les tables public.*
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.stories enable row level security;
alter table public.story_characters_public enable row level security;
alter table public.games enable row level security;
alter table public.game_state enable row level security;
alter table public.game_players enable row level security;
alter table public.game_events enable row level security;
alter table public.player_discoveries enable row level security;
alter table public.votes enable row level security;
alter table public.game_results enable row level security;
alter table public.ai_interactions enable row level security;
alter table public.game_entitlements enable row level security;

-- Profils : chacun lit le sien, l'admin lit tout ; mise à jour du display_name seulement.
create policy "profiles read own or admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.is_admin());
create policy "profiles update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Enquêtes : lecture des enquêtes actives ; écriture réservée aux admins non anonymes.
create policy "stories read active" on public.stories
  for select to authenticated
  using (is_active or private.is_admin());
create policy "admins only" on public.stories
  for all to authenticated
  using (private.is_admin()) with check (private.is_admin());
-- Un invité anonyme ne peut jamais écrire sur les enquêtes, même s'il possède un profil admin.
-- Politiques restrictives limitées aux écritures : la lecture des enquêtes actives reste permise aux invités.
create policy "no anonymous admin insert" on public.stories
  as restrictive for insert to authenticated
  with check ((select (auth.jwt() ->> 'is_anonymous')::boolean) is false);
create policy "no anonymous admin update" on public.stories
  as restrictive for update to authenticated
  using ((select (auth.jwt() ->> 'is_anonymous')::boolean) is false)
  with check ((select (auth.jwt() ->> 'is_anonymous')::boolean) is false);
create policy "no anonymous admin delete" on public.stories
  as restrictive for delete to authenticated
  using ((select (auth.jwt() ->> 'is_anonymous')::boolean) is false);

-- Personnages publics : lisibles pour les versions publiées ou les parties de l'utilisateur.
create policy "story characters readable" on public.story_characters_public
  for select to authenticated
  using (private.can_read_story_version(story_version_id));
create policy "admins manage story characters" on public.story_characters_public
  for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

-- Parties : seuls les membres (et l'admin) lisent. Aucune écriture client.
create policy "members read game" on public.games
  for select to authenticated
  using (private.is_game_member(id) or private.is_admin());
create policy "admins manage games" on public.games
  for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy "members read state" on public.game_state
  for select to authenticated
  using (private.is_game_member(game_id) or private.is_admin());
create policy "admins manage state" on public.game_state
  for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy "members read players" on public.game_players
  for select to authenticated
  using (private.is_game_member(game_id) or private.is_admin());
create policy "admins manage players" on public.game_players
  for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

-- Événements : membres pour les événements publics ; le destinataire pour un événement privé.
create policy "members read public events" on public.game_events
  for select to authenticated
  using (
    private.is_admin()
    or (
      private.is_game_member(game_id)
      and (visibility = 'public' or private.owns_game_player(target_player_id))
    )
  );

-- Découvertes : indices publics du groupe + mes découvertes personnelles.
create policy "members read discoveries" on public.player_discoveries
  for select to authenticated
  using (
    private.is_admin()
    or (
      private.is_game_member(game_id)
      and (game_player_id is null or private.owns_game_player(game_player_id))
    )
  );

-- Votes : jamais lisibles par les clients (écriture et lecture via le serveur uniquement).
create policy "no client read votes" on public.votes
  for select to authenticated using (false);

create policy "members read results" on public.game_results
  for select to authenticated
  using (private.is_game_member(game_id) or private.is_admin());

create policy "players read own ai" on public.ai_interactions
  for select to authenticated
  using (private.owns_game_player(game_player_id) or private.is_admin());

create policy "admins manage entitlements" on public.game_entitlements
  for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

-- ---------------------------------------------------------------------------
-- Droits (en Supabase, les rôles authenticated/anon existent déjà)
-- ---------------------------------------------------------------------------
grant usage on schema private to authenticated;
grant usage on schema public to authenticated;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

grant select, insert, update, delete on public.stories to authenticated;
grant select, insert, update, delete on public.story_characters_public to authenticated;

grant select on public.games, public.game_state, public.game_players, public.game_events,
  public.player_discoveries, public.game_results, public.ai_interactions, public.game_entitlements
  to authenticated;
grant select on public.stories, public.story_characters_public to anon;

-- Aucun droit d'écriture client sur les tables de jeu, votes, événements, résultats, IA.
revoke insert, update, delete on public.games, public.game_state, public.game_players, public.game_events,
  public.player_discoveries, public.votes, public.game_results, public.ai_interactions, public.game_entitlements
  from authenticated, anon;
revoke all on public.votes from anon;

-- Fonctions appelables par un utilisateur connecté (uniquement via les routes serveur en pratique,
-- le schéma private n'étant pas exposé par l'API Supabase).
grant execute on function private.is_game_member(uuid) to authenticated;
grant execute on function private.owns_game_player(uuid) to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.can_read_story_version(uuid) to authenticated;
grant execute on function private.get_my_role(uuid) to authenticated;
grant execute on function private.get_my_clues(uuid) to authenticated;
grant execute on function private.get_reveal(uuid) to authenticated;
grant execute on function private.tally_votes(uuid) to authenticated;

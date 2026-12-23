-- ============================================================================
-- Jubensha IA — 0005 : droits minimaux et verrou des questions au Sage
-- ============================================================================

-- Supabase accorde par défaut tous les droits sur les tables de public à anon et authenticated.
-- Sans cette remise à plat, « grant update (display_name) » (0002) ne limite rien : un utilisateur
-- possédant un profil pourrait modifier sa colonne role et devenir admin.
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select, insert, update, delete on public.stories, public.story_characters_public to authenticated;
grant select on public.games, public.game_state, public.game_players, public.game_events,
  public.player_discoveries, public.game_results, public.ai_interactions, public.game_entitlements
  to authenticated;
grant select on public.stories, public.story_characters_public to anon;

-- Une seule question au Sage à la fois par joueur, même avec plusieurs instances du serveur.
-- L'expiration libère le verrou si une instance s'arrête en cours de réponse.
create table private.ai_locks (
  game_player_id uuid primary key references public.game_players on delete cascade,
  token uuid not null,
  expires_at timestamptz not null
);

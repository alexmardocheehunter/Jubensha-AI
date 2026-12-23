import type { GmReply } from './gm';

export type { GmReply };

export type GameStatus =
  | 'waiting'
  | 'ready'
  | 'in_progress'
  | 'paused'
  | 'voting'
  | 'revealing'
  | 'completed'
  | 'cancelled';

export const TERMINAL_STATUSES: GameStatus[] = ['completed', 'cancelled'];

export type StepPhase = 'discovery' | 'investigation' | 'voting' | 'reveal';

export type HairStyle = 'puff' | 'fade' | 'wrap' | 'braids' | 'locks' | 'short';

export interface CharacterArt {
  skin: string;
  hair: HairStyle;
  top: string;
  bg: string;
  lamp?: boolean;
}

export interface PublicCharacter {
  id: string;
  name: string;
  short_name: string;
  role: string;
  public_text: string;
  art: CharacterArt | null;
}

export interface StorySummary {
  slug: string;
  title: string;
  summary: string;
  duration_min: number;
  min_players: number;
  max_players: number;
  difficulty: number;
  access: 'free' | 'paid';
  cover_url: string | null;
}

export interface PublicStep {
  id: string;
  phase: StepPhase;
  label: string;
  mission: string | null;
  duration_min: number | null;
}

export interface StoryDetail extends StorySummary {
  location: string;
  characters: PublicCharacter[];
  clues_count: number;
  steps: PublicStep[];
  gm_suggestions: string[];
}

export interface EngineFlags {
  host_actions: string[];
  fired_events: string[];
}

export interface EngineState {
  status: GameStatus;
  step_id: string | null;
  phase_ends_at: string | null;
  step_started_at: string | null;
  started_at: string | null;
  paused_at: string | null;
  reveal_index: number;
  revision: number;
  last_seq: number;
  flags: EngineFlags;
}

export interface PublicPlayer {
  id: string;
  pseudo: string;
  is_host: boolean;
  is_playing: boolean;
  role_read: boolean;
  joined_at: string;
}

export interface GameEventView {
  seq: number;
  type: string;
  revision: number;
  visibility: 'public' | 'private';
  payload: Record<string, unknown>;
  created_at: string;
}

export interface GameStateView {
  game_id: string;
  status: GameStatus;
  step_id: string | null;
  step: PublicStep | null;
  phase_ends_at: string | null;
  started_at: string | null;
  reveal_index: number;
  reveal_total: number;
  revision: number;
  last_seq: number;
  server_time: string;
  hint: string;
  me: {
    player_id: string;
    pseudo: string;
    is_host: boolean;
    role_read: boolean;
    voted: boolean;
    character_id: string | null;
  };
  players_count: number;
  players_ready: number;
  voted_count: number;
  min_players: number;
  max_players: number;
  /** Personnages en jeu dans cette partie (ensemble public, sans lien joueur ↔ personnage). */
  cast_character_ids: string[];
  story_title: string;
  story_slug: string;
  ai_remaining: number;
}

export interface GameView {
  id: string;
  code: string;
  status: GameStatus;
  story_slug: string;
  story_title: string;
  created_at: string;
  expires_at: string;
  is_active: boolean;
}

export interface GameSnapshot {
  game: GameView;
  state: GameStateView;
  players: PublicPlayer[];
  story_public: StoryDetail;
  me: {
    game_player_id: string;
    pseudo: string;
    is_host: boolean;
  };
}

export interface MyClue {
  clue_id: string;
  title: string;
  body: string;
  audience: 'public' | 'personal';
  scope_label: string;
  discovered_at: string;
}

export interface RelationView {
  character_id: string;
  name: string;
  short_name: string;
  relation: string;
}

export interface MyRole {
  character: PublicCharacter;
  secret: string;
  objective: string | null;
  relations: RelationView[];
  clues: MyClue[];
  clues_total: number;
}

export interface RevealCulpritItem {
  kind: 'culprit';
  character: PublicCharacter;
  explanation: string;
  correct_count: number;
  total_players: number;
  votes: { character_id: string; name: string; short_name: string; count: number }[];
}

export interface RevealTimelineItem {
  kind: 'timeline';
  entries: { at: string; text: string }[];
}

export interface RevealSecretsItem {
  kind: 'secrets';
  items: { character: PublicCharacter; secret: string }[];
}

export type RevealItem = RevealCulpritItem | RevealTimelineItem | RevealSecretsItem;

export interface GameResults {
  story_title: string;
  story_slug: string;
  date: string;
  correct_count: number;
  total_players: number;
  duration_sec: number;
  culprit: { id: string; name: string; short_name: string; art: CharacterArt | null };
  titles: { pseudo: string; title_id: string; label: string }[];
  players: { pseudo: string; is_host: boolean }[];
}

export interface AiReplyResponse {
  reply: GmReply;
  remaining: number;
  mode: 'llm' | 'offline';
}

export interface AiHistoryItem {
  id: string;
  question: string;
  reply: GmReply;
  created_at: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface JoinPreview {
  game_id: string;
  code: string;
  story_title: string;
  story_slug: string;
  players_count: number;
  max_players: number;
  status: GameStatus;
  expires_at: string;
  already_member: boolean;
  my_pseudo: string | null;
}

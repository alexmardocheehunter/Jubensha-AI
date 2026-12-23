import type { EngineState, GameStatus, PublicCharacter, PublicStep, RevealItem } from '@jubensha/shared';
import type { Story } from '@jubensha/story';

export interface EnginePlayer {
  id: string;
  pseudo: string;
  is_host: boolean;
  is_playing: boolean;
  role_read: boolean;
  character_id: string | null;
  joined_at?: string;
}

export interface EngineVote {
  voter_player_id: string;
  accused_character_id: string;
  created_at: string;
}

export interface PublishedClueRow {
  clue_id: string;
  game_player_id: string | null;
}

export interface EngineContext {
  state: EngineState;
  story: Story;
  players: EnginePlayer[];
  votes: EngineVote[];
  publishedClues: PublishedClueRow[];
  now: Date;
}

export interface EngineEvent {
  type: string;
  visibility: 'public' | 'private';
  targetPlayerId?: string;
  payload: Record<string, unknown>;
}

export interface EngineTitleResult {
  pseudo: string;
  title_id: string;
  label: string;
}

export interface EngineResults {
  correct_count: number;
  total_players: number;
  duration_sec: number;
  titles: EngineTitleResult[];
}

export type EngineEffect =
  | { kind: 'publish_clue'; clue_id: string; game_player_id: string | null }
  | { kind: 'mark_role_read'; game_player_id: string }
  | { kind: 'insert_vote'; voter_player_id: string; accused_character_id: string }
  | { kind: 'save_results'; results: EngineResults };

export interface EngineError {
  status: number;
  code: string;
  message: string;
}

export interface ReduceSuccess {
  ok: true;
  state: EngineState;
  events: EngineEvent[];
  effects: EngineEffect[];
  response?: Record<string, unknown>;
}

export interface ReduceFailure {
  ok: false;
  error: EngineError;
}

export type ReduceResult = ReduceSuccess | ReduceFailure;

export type EngineAction =
  | { type: 'start' }
  | { type: 'mark_role_read' }
  | { type: 'tick' }
  | { type: 'host_action'; action: string }
  | { type: 'open_vote' }
  | { type: 'close_vote' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'next_step' }
  | { type: 'cancel' }
  | { type: 'vote_cast'; accused_character_id: string };

export interface RevealSuccess {
  ok: true;
  state: EngineState;
  events: EngineEvent[];
  effects: EngineEffect[];
  item: RevealItem;
  reveal_index: number;
  completed: boolean;
}

export type RevealResult = RevealSuccess | ReduceFailure;

export interface PublicStoryCharacter extends PublicCharacter {}
export interface PublicStoryStep extends PublicStep {}

export type { Story, GameStatus, EngineState };

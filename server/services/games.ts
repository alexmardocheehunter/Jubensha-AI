import { randomInt } from 'node:crypto';
import {
  computeHint,
  playingPlayers,
  recomputeLobbyStatus,
  reduce,
  reduceReveal,
  revealSequenceOf,
  toPublicCharacter,
  type EngineContext,
  type EngineEffect,
  type EngineEvent,
  type EnginePlayer,
  type EngineState,
  type EngineVote,
} from '@jubensha/engine';
import { StorySchema, toPublicStory, type Story } from '@jubensha/story';
import type {
  GameResults,
  GameStateView,
  GameStatus,
  GameView,
  MyClue,
  MyRole,
  PublicPlayer,
  PublicStep,
  RelationView,
  RevealItem,
} from '@jubensha/shared';
import type { Db, Queryable } from '../lib/db';
import { serverEnv } from '../lib/env';
import { ApiException, conflict, forbidden, notFound } from '../lib/http';
import { generateRejoinCode, generateRoomCode, hashRejoinCode, verifyRejoinCode } from '../lib/codes';
import { realtime, type RealtimeEvent } from '../lib/realtime';

// ---------------------------------------------------------------------------
// Utilitaires de lecture des lignes
// ---------------------------------------------------------------------------

export function toIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export function parseStoryContent(content: unknown): Story {
  return StorySchema.parse(parseJson<unknown>(content, {}));
}

interface GameDbRow {
  id: string;
  code: string;
  story_version_id: string;
  host_user_id: string | null;
  created_at: Date | string;
  expires_at: Date | string;
  is_active: boolean;
  ai_cost_estimate: string | number;
  content: unknown;
  story_slug: string;
  story_title: string;
}

interface StateRow {
  game_id: string;
  status: GameStatus;
  step_id: string | null;
  phase_ends_at: Date | string | null;
  step_started_at: Date | string | null;
  started_at: Date | string | null;
  paused_at: Date | string | null;
  reveal_index: number;
  revision: number | string | bigint;
  last_seq: number | string | bigint;
  flags: unknown;
  updated_at: Date | string;
}

interface PlayerRow {
  id: string;
  game_id: string;
  user_id: string | null;
  pseudo: string;
  is_host: boolean;
  is_playing: boolean;
  role_read_at: Date | string | null;
  joined_at: Date | string;
  character_id: string | null;
}

const GAME_SELECT = `
  select g.id, g.code, g.story_version_id, g.host_user_id, g.created_at, g.expires_at, g.is_active, g.ai_cost_estimate,
         sv.content, s.slug as story_slug, s.title as story_title
  from public.games g
  join private.story_versions sv on sv.id = g.story_version_id
  join public.stories s on s.id = sv.story_id
`;

/** `lock` : à utiliser dans toute transaction qui modifie la partie, pour que deux requêtes simultanées passent l'une après l'autre. */
async function loadGameRow(q: Queryable, gameId: string, lock = false): Promise<GameDbRow | undefined> {
  const rows = await q.query<GameDbRow>(`${GAME_SELECT} where g.id = $1${lock ? ' for update of g' : ''}`, [gameId]);
  return rows[0];
}

async function loadStateRow(q: Queryable, gameId: string): Promise<StateRow | undefined> {
  const rows = await q.query<StateRow>('select * from public.game_state where game_id = $1', [gameId]);
  return rows[0];
}

export function rowToEngineState(row: StateRow): EngineState {
  const flags = parseJson<{ host_actions?: string[]; fired_events?: string[] }>(row.flags, {});
  return {
    status: row.status,
    step_id: row.step_id,
    phase_ends_at: toIso(row.phase_ends_at),
    step_started_at: toIso(row.step_started_at),
    started_at: toIso(row.started_at),
    paused_at: toIso(row.paused_at),
    reveal_index: Number(row.reveal_index ?? 0),
    revision: Number(row.revision ?? 0),
    last_seq: Number(row.last_seq ?? 0),
    flags: { host_actions: flags.host_actions ?? [], fired_events: flags.fired_events ?? [] },
  };
}

async function loadPlayers(q: Queryable, gameId: string): Promise<EnginePlayer[]> {
  const rows = await q.query<PlayerRow>(
    `select gp.id, gp.game_id, gp.user_id, gp.pseudo, gp.is_host, gp.is_playing, gp.role_read_at, gp.joined_at, pr.character_id
     from public.game_players gp
     left join private.player_roles pr on pr.game_player_id = gp.id
     where gp.game_id = $1
     order by gp.joined_at asc, gp.pseudo asc`,
    [gameId],
  );
  return rows.map((r) => ({
    id: r.id,
    pseudo: r.pseudo,
    is_host: r.is_host,
    is_playing: r.is_playing,
    role_read: !!r.role_read_at,
    character_id: r.character_id ?? null,
    joined_at: toIso(r.joined_at) ?? undefined,
  }));
}

async function loadVotes(q: Queryable, gameId: string): Promise<EngineVote[]> {
  const rows = await q.query<{ voter_player_id: string; accused_character_id: string; created_at: Date | string }>(
    'select voter_player_id, accused_character_id, created_at from public.votes where game_id = $1 and round = 1 order by created_at asc, voter_player_id asc',
    [gameId],
  );
  return rows.map((r) => ({ voter_player_id: r.voter_player_id, accused_character_id: r.accused_character_id, created_at: toIso(r.created_at) ?? '' }));
}

async function loadPublishedClues(q: Queryable, gameId: string): Promise<{ clue_id: string; game_player_id: string | null }[]> {
  return q.query<{ clue_id: string; game_player_id: string | null }>('select clue_id, game_player_id from public.player_discoveries where game_id = $1', [gameId]);
}

function buildEngineCtx(state: EngineState, story: Story, players: EnginePlayer[], votes: EngineVote[], published: { clue_id: string; game_player_id: string | null }[], now = new Date()): EngineContext {
  return { state, story, players, votes, publishedClues: published, now };
}

async function loadEngineCtx(q: Queryable, gameId: string, story: Story, now = new Date()): Promise<EngineContext> {
  const stateRow = await loadStateRow(q, gameId);
  if (!stateRow) throw notFound('État de partie introuvable.');
  const [players, votes, published] = await Promise.all([loadPlayers(q, gameId), loadVotes(q, gameId), loadPublishedClues(q, gameId)]);
  return buildEngineCtx(rowToEngineState(stateRow), story, players, votes, published, now);
}

// ---------------------------------------------------------------------------
// Persistance d'une transition (état + événements + effets) dans la transaction
// ---------------------------------------------------------------------------

interface InsertedEvent extends RealtimeEvent {
  created_at: string;
}

function applyEffectsSql(q: Queryable, gameId: string, effects: EngineEffect[], nowIso: string): Promise<unknown> {
  return (async () => {
    for (const eff of effects) {
      if (eff.kind === 'publish_clue') {
        await q.query(
          `insert into public.player_discoveries (game_id, game_player_id, clue_id, discovered_at)
           values ($1, $2, $3, $4) on conflict do nothing`,
          [gameId, eff.game_player_id, eff.clue_id, nowIso],
        );
      } else if (eff.kind === 'mark_role_read') {
        await q.query('update public.game_players set role_read_at = $2 where id = $1 and role_read_at is null', [eff.game_player_id, nowIso]);
      } else if (eff.kind === 'insert_vote') {
        await q.query(
          `insert into public.votes (game_id, round, voter_player_id, accused_character_id, created_at)
           values ($1, 1, $2, $3, $4)`,
          [gameId, eff.voter_player_id, eff.accused_character_id, nowIso],
        );
      } else if (eff.kind === 'save_results') {
        await q.query(
          `insert into public.game_results (game_id, correct_count, total_players, duration_sec, titles, completed_at)
           values ($1, $2, $3, $4, $5::jsonb, $6)
           on conflict (game_id) do update set correct_count = excluded.correct_count, total_players = excluded.total_players,
             duration_sec = excluded.duration_sec, titles = excluded.titles, completed_at = excluded.completed_at`,
          [gameId, eff.results.correct_count, eff.results.total_players, eff.results.duration_sec, JSON.stringify(eff.results.titles), nowIso],
        );
      }
    }
  })();
}

async function persistTransition(
  q: Queryable,
  gameId: string,
  prev: EngineState,
  next: EngineState,
  events: EngineEvent[],
  effects: EngineEffect[],
  opts: { clientActionId?: string | null; now?: Date } = {},
): Promise<{ nextState: EngineState; events: InsertedEvent[] }> {
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const hasEvents = events.length > 0;
  next.revision = prev.revision + (hasEvents ? 1 : 0);
  next.last_seq = prev.last_seq + events.length;

  await q.query(
    `update public.game_state set
       status = $2, step_id = $3, phase_ends_at = $4, step_started_at = $5, started_at = $6, paused_at = $7,
       reveal_index = $8, revision = $9, last_seq = $10, flags = $11::jsonb, updated_at = $12
     where game_id = $1`,
    [
      gameId,
      next.status,
      next.step_id,
      next.phase_ends_at,
      next.step_started_at,
      next.started_at,
      next.paused_at,
      next.reveal_index,
      next.revision,
      next.last_seq,
      JSON.stringify(next.flags),
      nowIso,
    ],
  );

  const inserted: InsertedEvent[] = [];
  let seq = prev.last_seq;
  for (let i = 0; i < events.length; i++) {
    seq += 1;
    const ev = events[i];
    const publicPayload = ev.visibility === 'public' ? ev.payload : {};
    const clientActionId = i === 0 ? (opts.clientActionId ?? null) : null;
    await q.query(
      `insert into public.game_events (game_id, seq, type, visibility, target_player_id, public_payload, revision, client_action_id, created_at)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
      [gameId, seq, ev.type, ev.visibility, ev.visibility === 'private' ? (ev.targetPlayerId ?? null) : null, JSON.stringify(publicPayload), next.revision, clientActionId, nowIso],
    );
    inserted.push({
      seq,
      type: ev.type,
      revision: next.revision,
      payload: publicPayload,
      visibility: ev.visibility,
      targetPlayerId: ev.visibility === 'private' ? (ev.targetPlayerId ?? null) : null,
      created_at: nowIso,
    });
  }

  await applyEffectsSql(q, gameId, effects, nowIso);

  if (next.status === 'completed' || next.status === 'cancelled') {
    await q.query('update public.games set is_active = false where id = $1', [gameId]);
  }
  return { nextState: next, events: inserted };
}

function toRealtime(events: InsertedEvent[]): RealtimeEvent[] {
  return events.map((e) => ({ seq: e.seq, type: e.type, revision: e.revision, payload: e.payload, visibility: e.visibility, targetPlayerId: e.targetPlayerId }));
}

function mapEngineError(error: { status: number; code: string; message: string }): never {
  throw new ApiException(error.status, error.code, error.message);
}

// ---------------------------------------------------------------------------
// Vue d'état publique (aucun secret)
// ---------------------------------------------------------------------------

export interface StateViewDeps {
  gameId: string;
  player: PlayerRow;
  state: EngineState;
  story: Story;
  storySlug: string;
  storyTitle: string;
  ctx: EngineContext;
  now: Date;
  aiRemaining: number;
}

export function buildStateView(deps: StateViewDeps): GameStateView {
  const { player, state, story, ctx, now, aiRemaining } = deps;
  const step = state.step_id ? story.steps.find((s) => s.id === state.step_id) : undefined;
  const playing = playingPlayers(ctx.players);
  const publicStep: PublicStep | null = step
    ? { id: step.id, phase: step.phase, label: step.label, mission: step.mission, duration_min: step.duration_min }
    : null;
  const revealTotal = step?.phase === 'reveal' ? revealSequenceOf(ctx).length : 0;
  const meEngine = ctx.players.find((p) => p.id === player.id);
  return {
    game_id: deps.gameId,
    status: state.status,
    step_id: state.step_id,
    step: publicStep,
    phase_ends_at: state.phase_ends_at,
    started_at: state.started_at,
    reveal_index: state.reveal_index,
    reveal_total: revealTotal,
    revision: state.revision,
    last_seq: state.last_seq,
    server_time: now.toISOString(),
    hint: computeHint(ctx, player.id),
    me: {
      player_id: player.id,
      pseudo: player.pseudo,
      is_host: player.is_host,
      role_read: meEngine?.role_read ?? !!player.role_read_at,
      voted: ctx.votes.some((v) => v.voter_player_id === player.id),
      character_id: meEngine?.character_id ?? null,
    },
    players_count: ctx.players.length,
    players_ready: playing.filter((p) => p.role_read).length,
    voted_count: ctx.votes.length,
    min_players: story.players.min,
    max_players: story.players.max,
    cast_character_ids: [...new Set(playing.map((p) => p.character_id).filter((id): id is string => !!id))],
    story_title: deps.storyTitle,
    story_slug: deps.storySlug,
    ai_remaining: aiRemaining,
  };
}

async function aiRemainingFor(q: Queryable, gameId: string, playerId: string): Promise<number> {
  const rows = await q.query<{ c: number }>('select count(*)::int as c from public.ai_interactions where game_id = $1 and game_player_id = $2', [gameId, playerId]);
  return Math.max(0, 25 - (rows[0]?.c ?? 0));
}

async function assertMember(q: Queryable, gameId: string, userId: string, lock = false): Promise<{ game: GameDbRow; player: PlayerRow }> {
  const game = await loadGameRow(q, gameId, lock);
  if (!game) throw notFound('Partie introuvable.');
  const players = await q.query<PlayerRow>('select * from public.game_players where game_id = $1 order by joined_at asc', [gameId]);
  const player = players.find((p) => p.user_id === userId);
  if (!player) throw forbidden('Tu n’es pas membre de cette partie.', 'not_member');
  return { game, player };
}

async function buildStateViewFromDb(q: Queryable, game: GameDbRow, player: PlayerRow, now = new Date()): Promise<{ stateView: GameStateView; story: Story; ctx: EngineContext; game: GameDbRow; player: PlayerRow }> {
  const story = parseStoryContent(game.content);
  const ctx = await loadEngineCtx(q, game.id, story, now);
  const aiRemaining = await aiRemainingFor(q, game.id, player.id);
  const stateView = buildStateView({
    gameId: game.id,
    player,
    state: ctx.state,
    story,
    storySlug: game.story_slug,
    storyTitle: game.story_title,
    ctx,
    now,
    aiRemaining,
  });
  return { stateView, story, ctx, game, player };
}

// ---------------------------------------------------------------------------
// Transitions paresseuses : minuterie, événements, expiration / inactivité 6 h
// ---------------------------------------------------------------------------

const INACTIVITY_MS = 6 * 3600 * 1000;

export async function maybeLazyAdvance(db: Db, gameId: string): Promise<void> {
  const out = await db.tx(async (q) => {
    const gameRows = await q.query<GameDbRow>(`${GAME_SELECT} where g.id = $1 for update of g`, [gameId]);
    const game = gameRows[0];
    if (!game) return { events: [] as RealtimeEvent[] };
    const stateRow = await loadStateRow(q, gameId);
    if (!stateRow) return { events: [] as RealtimeEvent[] };
    const state = rowToEngineState(stateRow);
    const now = new Date();
    if (state.status === 'completed' || state.status === 'cancelled') {
      if (game.is_active) await q.query('update public.games set is_active = false where id = $1', [gameId]);
      return { events: [] as RealtimeEvent[] };
    }
    // Dernière activité = dernière transition persistée (game_state.updated_at), mise à jour par joins et actions.
    const updatedRaw = stateRow.updated_at;
    const updatedAt = updatedRaw instanceof Date ? updatedRaw.getTime() : Date.parse(String(updatedRaw));
    const expired = now.getTime() > new Date(game.expires_at as Date | string).getTime();
    const idle = Number.isFinite(updatedAt) && now.getTime() - updatedAt > INACTIVITY_MS;
    if (!expired && !idle) {
      const storyPreview = parseStoryContent(game.content);
      const step = storyPreview.steps.find((s) => s.id === state.step_id);
      // Rien à faire (ni expiration, ni minuterie d'enquête en cours) : on évite une transaction inutile.
      if (state.status !== 'in_progress' || step?.phase !== 'investigation') return { events: [] as RealtimeEvent[] };
    }
    const story = parseStoryContent(game.content);
    const ctx = await loadEngineCtx(q, gameId, story, now);
    const host = ctx.players.find((p) => p.is_host);
    const actorId = host?.id ?? ctx.players[0]?.id ?? '';

    if (expired || idle) {
      const res = reduce(ctx, { type: 'cancel' }, actorId);
      if (!res.ok) return { events: [] as RealtimeEvent[] };
      const persisted = await persistTransition(q, gameId, ctx.state, res.state, res.events, res.effects, { now });
      return { events: toRealtime(persisted.events) };
    }

    const currentStep = story.steps.find((s) => s.id === state.step_id);
    if (state.status === 'in_progress' && currentStep?.phase === 'investigation') {
      const res = reduce(ctx, { type: 'tick' }, actorId);
      if (res.ok && res.events.length > 0) {
        const persisted = await persistTransition(q, gameId, ctx.state, res.state, res.events, res.effects, { now });
        return { events: toRealtime(persisted.events) };
      }
    }
    return { events: [] as RealtimeEvent[] };
  });
  if (out.events.length > 0) realtime.publish(gameId, out.events);
}

// ---------------------------------------------------------------------------
// Création / aperçu / rejoindre / reprise
// ---------------------------------------------------------------------------

export async function createGame(db: Db, input: { userId: string; storySlug: string; pseudo: string }) {
  const out = await db.tx(async (q) => {
    const stories = await q.query<{ id: string; title: string; current_version_id: string | null; is_active: boolean }>(
      'select id, title, current_version_id, is_active from public.stories where slug = $1',
      [input.storySlug],
    );
    const story = stories[0];
    if (!story || !story.is_active || !story.current_version_id) {
      throw new ApiException(403, 'not_allowed', 'Cette aventure n’est pas disponible pour le moment.');
    }
    let code = '';
    for (let attempt = 0; attempt < 25; attempt++) {
      const candidate = generateRoomCode();
      const taken = await q.query('select 1 from public.games where code = $1 and is_active = true', [candidate]);
      if (taken.length === 0) {
        code = candidate;
        break;
      }
    }
    if (!code) throw new ApiException(503, 'code_exhausted', 'Impossible de générer un code de salle, réessaie.');
    const expiresAt = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
    const gameRows = await q.query<{ id: string }>(
      `insert into public.games (code, story_version_id, host_user_id, expires_at, is_active)
       values ($1, $2, $3, $4, true) returning id`,
      [code, story.current_version_id, input.userId, expiresAt],
    );
    const gameId = gameRows[0].id;
    await q.query(`insert into public.game_state (game_id, status) values ($1, 'waiting')`, [gameId]);
    const playerRows = await q.query<{ id: string }>(
      `insert into public.game_players (game_id, user_id, pseudo, is_host, is_playing) values ($1, $2, $3, true, true) returning id`,
      [gameId, input.userId, input.pseudo],
    );
    const playerId = playerRows[0].id;
    const rejoinCode = generateRejoinCode();
    await q.query('insert into private.player_secrets (game_player_id, rejoin_code_hash, rejoin_attempts) values ($1, $2, 0)', [playerId, hashRejoinCode(rejoinCode)]);
    return {
      game_id: gameId,
      code,
      join_url: `${serverEnv.appUrl}/j/${code}`,
      me: { game_player_id: playerId, pseudo: input.pseudo, rejoin_code: rejoinCode },
    };
  });
  return out;
}

export async function getJoinPreview(db: Db, rawCode: string, userId: string | null) {
  const code = rawCode.toUpperCase();
  const active = await db.query<{ id: string }>('select id from public.games where code = $1 and is_active = true order by created_at desc limit 1', [code]);
  if (active[0]) await maybeLazyAdvance(db, active[0].id);
  return db.tx(async (q) => {
    const rows = await q.query<GameDbRow & { min_players: number; max_players: number }>(
      `${GAME_SELECT.replace('select g.id,', 'select s.min_players, s.max_players, g.id,')} where g.code = $1 and g.is_active = true order by g.created_at desc limit 1`,
      [code],
    );
    const game = rows[0];
    if (!game) {
      const any = await q.query<{ is_active: boolean }>('select is_active from public.games where code = $1 order by created_at desc limit 1', [code]);
      if (any[0]) throw new ApiException(410, 'expired', 'Cette partie est terminée ou a expiré.');
      throw notFound('Aucune partie avec ce code.');
    }
    if (new Date(game.expires_at as string).getTime() < Date.now()) throw new ApiException(410, 'expired', 'Cette partie est terminée ou a expiré.');
    const stateRow = await loadStateRow(q, game.id);
    const players = await q.query<PlayerRow>('select * from public.game_players where game_id = $1 order by joined_at asc', [game.id]);
    const mine = userId ? players.find((p) => p.user_id === userId) : undefined;
    return {
      game_id: game.id,
      code: game.code,
      story_title: game.story_title,
      story_slug: game.story_slug,
      players_count: players.length,
      min_players: rows[0].min_players,
      max_players: rows[0].max_players,
      status: stateRow?.status ?? 'waiting',
      expires_at: toIso(game.expires_at),
      already_member: !!mine,
      my_pseudo: mine?.pseudo ?? null,
    };
  });
}

export async function joinGame(db: Db, input: { userId: string; code: string; pseudo: string }) {
  const code = input.code.toUpperCase();
  const active = await db.query<{ id: string }>('select id from public.games where code = $1 and is_active = true order by created_at desc limit 1', [code]);
  if (active[0]) await maybeLazyAdvance(db, active[0].id);
  const out = await db.tx(async (q) => {
    const rows = await q.query<GameDbRow>(`${GAME_SELECT} where g.code = $1 and g.is_active = true for update of g`, [code]);
    const game = rows[0];
    if (!game) {
      const any = await q.query('select 1 from public.games where code = $1 limit 1', [code]);
      if (any[0]) throw new ApiException(410, 'expired', 'Cette partie est terminée ou a expiré.');
      throw notFound('Aucune partie avec ce code.');
    }
    if (new Date(game.expires_at as string).getTime() < Date.now()) throw new ApiException(410, 'expired', 'Cette partie est terminée ou a expiré.');
    const story = parseStoryContent(game.content);
    const stateRow = await loadStateRow(q, game.id);
    if (!stateRow) throw notFound('État de partie introuvable.');
    const state = rowToEngineState(stateRow);
    const existing = await q.query<PlayerRow>('select * from public.game_players where game_id = $1 and user_id = $2', [game.id, input.userId]);
    if (existing[0]) {
      const rejoinCode = generateRejoinCode();
      await q.query('update private.player_secrets set rejoin_code_hash = $2, rejoin_attempts = 0 where game_player_id = $1', [existing[0].id, hashRejoinCode(rejoinCode)]);
      return {
        result: { game_id: game.id, me: { game_player_id: existing[0].id, pseudo: existing[0].pseudo, rejoin_code: rejoinCode }, already_member: true },
        events: [] as RealtimeEvent[],
      };
    }
    if (state.status !== 'waiting' && state.status !== 'ready') {
      throw conflict('game_started', 'La partie a déjà commencé : demande à l’hôte de réinitialiser ton accès.');
    }
    const taken = await q.query('select 1 from public.game_players where game_id = $1 and lower(pseudo) = lower($2)', [game.id, input.pseudo]);
    if (taken[0]) throw conflict('pseudo_taken', 'Ce prénom est déjà pris dans cette partie. Choisis-en un autre.');
    const countRows = await q.query<{ c: number }>('select count(*)::int as c from public.game_players where game_id = $1', [game.id]);
    const count = countRows[0]?.c ?? 0;
    if (count >= story.players.max) throw conflict('full', 'La partie est complète.');
    const playerRows = await q.query<PlayerRow>(
      `insert into public.game_players (game_id, user_id, pseudo, is_host, is_playing) values ($1, $2, $3, false, true) returning *`,
      [game.id, input.userId, input.pseudo],
    );
    const player = playerRows[0];
    const rejoinCode = generateRejoinCode();
    await q.query('insert into private.player_secrets (game_player_id, rejoin_code_hash, rejoin_attempts) values ($1, $2, 0)', [player.id, hashRejoinCode(rejoinCode)]);
    const newStatus = recomputeLobbyStatus(state.status, count + 1, story);
    const nextState: EngineState = { ...state, status: newStatus };
    const event: EngineEvent = {
      type: 'player_joined',
      visibility: 'public',
      payload: {
        player_id: player.id,
        pseudo: player.pseudo,
        players_count: count + 1,
        players_ready: 0,
        min_players: story.players.min,
        max_players: story.players.max,
        status: newStatus,
      },
    };
    const persisted = await persistTransition(q, game.id, state, nextState, [event], []);
    return {
      result: { game_id: game.id, me: { game_player_id: player.id, pseudo: player.pseudo, rejoin_code: rejoinCode }, already_member: false },
      events: toRealtime(persisted.events),
    };
  });
  if (out.events.length > 0) realtime.publish((out.result as { game_id: string }).game_id, out.events);
  return out.result;
}

const REJOIN_LOCKED_MESSAGE = 'Trop d’essais : la reprise est bloquée. Demande à l’hôte de réinitialiser ton accès.';
const REJOIN_BAD_MESSAGE = 'Prénom ou code de reprise incorrect.';

export async function rejoinGame(db: Db, input: { gameId: string; userId: string; pseudo: string; rejoinCode: string }) {
  // Les échecs de code sont renvoyés (et non levés) depuis la transaction : le compteur d'essais
  // doit être COMMITÉ même quand la réponse est 401/423 (un throw annulerait l'incrément).
  const out = await db.tx(async (q) => {
    const game = await loadGameRow(q, input.gameId, true);
    if (!game) throw notFound('Partie introuvable.');
    const stateRow = await loadStateRow(q, input.gameId);
    if (!stateRow) throw notFound('État de partie introuvable.');
    const state = rowToEngineState(stateRow);
    if (state.status === 'cancelled') throw new ApiException(410, 'expired', 'Cette partie est terminée ou a expiré.');
    const players = await q.query<PlayerRow>('select * from public.game_players where game_id = $1 and lower(pseudo) = lower($2)', [input.gameId, input.pseudo]);
    const player = players[0];
    if (!player) return { failure: new ApiException(401, 'bad_code', REJOIN_BAD_MESSAGE), events: [] as RealtimeEvent[] };
    const secret = (await q.query<{ rejoin_code_hash: string; rejoin_attempts: number }>('select rejoin_code_hash, rejoin_attempts from private.player_secrets where game_player_id = $1', [player.id]))[0];
    if (!secret) return { failure: new ApiException(401, 'bad_code', REJOIN_BAD_MESSAGE), events: [] as RealtimeEvent[] };
    if (secret.rejoin_attempts >= 5) {
      return { failure: new ApiException(423, 'locked', REJOIN_LOCKED_MESSAGE), events: [] as RealtimeEvent[] };
    }
    if (!verifyRejoinCode(input.rejoinCode, secret.rejoin_code_hash)) {
      const attempts = secret.rejoin_attempts + 1;
      await q.query('update private.player_secrets set rejoin_attempts = $2 where game_player_id = $1', [player.id, attempts]);
      return {
        failure: attempts >= 5 ? new ApiException(423, 'locked', REJOIN_LOCKED_MESSAGE) : new ApiException(401, 'bad_code', REJOIN_BAD_MESSAGE),
        events: [] as RealtimeEvent[],
      };
    }
    // Le nouvel appareil récupère le personnage ; l'ancien perd l'accès (user_id réaffecté).
    const otherMine = await q.query<{ id: string }>('select id from public.game_players where game_id = $1 and user_id = $2 and id <> $3', [input.gameId, input.userId, player.id]);
    if (otherMine[0]) throw conflict('already_member', 'Ce téléphone est déjà inscrit dans la partie avec un autre prénom.');
    await q.query('update public.game_players set user_id = $2 where id = $1', [player.id, input.userId]);
    await q.query('update private.player_secrets set rejoin_attempts = 0 where game_player_id = $1', [player.id]);

    const event: EngineEvent = {
      type: 'player_rejoined',
      visibility: 'public',
      payload: { player_id: player.id, pseudo: player.pseudo },
    };
    const now = new Date();
    const persisted = await persistTransition(q, input.gameId, state, { ...state }, [event], [], { now });
    return {
      result: { me: { game_player_id: player.id, pseudo: player.pseudo }, game_id: input.gameId },
      events: toRealtime(persisted.events),
    };
  });
  if ('failure' in out && out.failure) throw out.failure;
  if (!('result' in out) || !out.result) throw new ApiException(500, 'internal_error', 'Reprise impossible.');
  if (out.events.length > 0) realtime.publish(input.gameId, out.events);
  return out.result;
}

// ---------------------------------------------------------------------------
// Démarrage et distribution des rôles
// ---------------------------------------------------------------------------

function shuffled<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Distribution déterministe des rôles : mélange du casting[n] (n = joueurs), un personnage unique par joueur. */
export function buildRoleAssignment(story: Story, playingIds: string[]): { game_player_id: string; character_id: string; allow_duplicate: boolean }[] {
  const cast = story.casting[String(playingIds.length)];
  if (!cast || cast.length !== playingIds.length) {
    throw new ApiException(409, 'not_ready', `Aucun casting prévu pour ${playingIds.length} joueurs.`);
  }
  const characters = shuffled(cast);
  return playingIds.map((playerId, i) => {
    const characterId = characters[i];
    const def = story.characters.find((c) => c.id === characterId);
    return { game_player_id: playerId, character_id: characterId, allow_duplicate: def?.allow_duplicate ?? false };
  });
}

export async function startGame(db: Db, input: { userId: string; gameId: string; revision: number }) {
  await maybeLazyAdvance(db, input.gameId);
  const out = await db.tx(async (q) => {
    const { game, player } = await assertMember(q, input.gameId, input.userId, true);
    if (!player.is_host) throw forbidden('Seul l’hôte peut lancer la partie.', 'not_host');
    const stateRow = await loadStateRow(q, input.gameId);
    if (!stateRow) throw notFound('État de partie introuvable.');
    const state = rowToEngineState(stateRow);
    if (Number(input.revision) !== state.revision) {
      throw conflict('revision_conflict', 'L’état a changé : recharge la partie avant de réessayer.');
    }
    const story = parseStoryContent(game.content);
    const ctx = await loadEngineCtx(q, input.gameId, story);
    if (ctx.state.status === 'waiting') {
      throw conflict('not_ready', `Il faut entre ${story.players.min} et ${story.players.max} joueurs pour lancer l’aventure.`);
    }
    const res = reduce(ctx, { type: 'start' }, player.id);
    if (!res.ok) mapEngineError(res.error);

    const playing = playingPlayers(ctx.players);
    const assignment = buildRoleAssignment(story, playing.map((p) => p.id));
    for (const a of assignment) {
      await q.query('insert into private.player_roles (game_id, game_player_id, character_id, allow_duplicate) values ($1, $2, $3, $4)', [input.gameId, a.game_player_id, a.character_id, a.allow_duplicate]);
    }
    const extra: EngineEvent[] = assignment.map((a) => ({
      type: 'role_assigned',
      visibility: 'private' as const,
      targetPlayerId: a.game_player_id,
      payload: {},
    }));
    const persisted = await persistTransition(q, input.gameId, ctx.state, res.state, [...res.events, ...extra], res.effects);
    const view = await buildStateViewFromDb(q, game, player);
    return { result: { state: view.stateView }, events: toRealtime(persisted.events), gameId: input.gameId };
  });
  realtime.publish(out.gameId, out.events);
  return out.result;
}

// ---------------------------------------------------------------------------
// Lectures
// ---------------------------------------------------------------------------

export async function getGameSnapshot(db: Db, input: { userId: string; gameId: string }) {
  await maybeLazyAdvance(db, input.gameId);
  return db.tx(async (q) => {
    const { game, player } = await assertMember(q, input.gameId, input.userId);
    const { stateView, story } = await buildStateViewFromDb(q, game, player);
    const players = await q.query<PlayerRow>('select * from public.game_players where game_id = $1 order by joined_at asc', [input.gameId]);
    const publicPlayers: PublicPlayer[] = players.map((p) => ({
      id: p.id,
      pseudo: p.pseudo,
      is_host: p.is_host,
      is_playing: p.is_playing,
      role_read: !!p.role_read_at,
      joined_at: toIso(p.joined_at)!,
    }));
    const gameView: GameView = {
      id: game.id,
      code: game.code,
      status: stateView.status,
      story_slug: game.story_slug,
      story_title: game.story_title,
      created_at: toIso(game.created_at)!,
      expires_at: toIso(game.expires_at)!,
      is_active: game.is_active,
    };
    return {
      game: gameView,
      state: stateView,
      players: publicPlayers,
      story_public: toPublicStory(story),
      me: { game_player_id: player.id, pseudo: player.pseudo, is_host: player.is_host },
    };
  });
}

const EVENT_SELECT = `select seq, type, visibility, target_player_id, public_payload, revision, created_at from public.game_events`;

export async function getStateSince(db: Db, input: { userId: string; gameId: string; since: number }) {
  await maybeLazyAdvance(db, input.gameId);
  return db.tx(async (q) => {
    const { game, player } = await assertMember(q, input.gameId, input.userId);
    const { stateView } = await buildStateViewFromDb(q, game, player);
    const rows = await q.query<{
      seq: number | string;
      type: string;
      visibility: 'public' | 'private';
      target_player_id: string | null;
      public_payload: unknown;
      revision: number | string;
      created_at: Date | string;
    }>(
      `${EVENT_SELECT} where game_id = $1 and seq > $2 and (visibility = 'public' or target_player_id = $3) order by seq asc limit 300`,
      [input.gameId, input.since, player.id],
    );
    const events = rows.map((r) => ({
      seq: Number(r.seq),
      type: r.type,
      revision: Number(r.revision),
      visibility: r.visibility,
      payload: r.visibility === 'public' ? parseJson<Record<string, unknown>>(r.public_payload, {}) : {},
      created_at: toIso(r.created_at)!,
    }));
    const players = await q.query<PlayerRow>('select * from public.game_players where game_id = $1 order by joined_at asc', [input.gameId]);
    const publicPlayers: PublicPlayer[] = players.map((p) => ({
      id: p.id,
      pseudo: p.pseudo,
      is_host: p.is_host,
      is_playing: p.is_playing,
      role_read: !!p.role_read_at,
      joined_at: toIso(p.joined_at)!,
    }));
    return { state: stateView, events, players: publicPlayers };
  });
}

export async function getMyRole(db: Db, input: { userId: string; gameId: string }): Promise<MyRole & { clues_total: number; game_player_id: string }> {
  await maybeLazyAdvance(db, input.gameId);
  return db.tx(async (q) => {
    const { game, player } = await assertMember(q, input.gameId, input.userId);
    const stateRow = await loadStateRow(q, input.gameId);
    const state = rowToEngineState(stateRow!);
    if (state.status === 'waiting' || state.status === 'ready') {
      throw conflict('not_started', 'La partie n’a pas encore commencé : ton rôle sera distribué au lancement.');
    }
    const story = parseStoryContent(game.content);
    // Accès aux secrets uniquement via les fonctions security definer private.* (règle absolue n°1).
    const claims = JSON.stringify({ sub: input.userId, role: 'authenticated', is_anonymous: true });
    await q.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true), set_config('request.jwt.claim.role', 'authenticated', true)`, [input.userId, claims]);
    const roleRows = await q.query<{ role: unknown }>('select private.get_my_role($1) as role', [input.gameId]);
    const role = parseJson<{
      character_id: string;
      character: MyRole['character'];
      secret: string;
      objective: string | null;
      relations: Record<string, string>;
      game_player_id: string;
    } | null>(roleRows[0]?.role, null);
    if (!role) throw conflict('not_started', 'Ton rôle n’est pas encore disponible.');

    const clueRows = await q.query<{ clues: unknown }>('select private.get_my_clues($1) as clues', [input.gameId]);
    const clues = parseJson<MyClue[]>(clueRows[0]?.clues, []);

    const relations: RelationView[] = Object.entries(role.relations ?? {}).map(([characterId, relation]) => {
      const c = story.characters.find((ch) => ch.id === characterId);
      return { character_id: characterId, name: c?.name ?? characterId, short_name: c?.short_name ?? characterId, relation };
    });

    return {
      character: role.character ?? toPublicCharacter(story.characters.find((c) => c.id === role.character_id)!),
      secret: role.secret,
      objective: role.objective,
      relations,
      clues,
      clues_total: story.clues.length,
      game_player_id: player.id,
    };
  });
}

// ---------------------------------------------------------------------------
// Actions de jeu (reduce + transaction)
// ---------------------------------------------------------------------------

export interface ActionInput {
  type: string;
  payload: Record<string, unknown>;
  revision?: number;
  client_action_id?: string;
}

interface ExistingActionEvent {
  seq: number | string;
  type: string;
  visibility: 'public' | 'private';
  target_player_id: string | null;
  public_payload: unknown;
  revision: number | string;
  created_at: Date | string;
}

export async function applyAction(db: Db, input: { userId: string; gameId: string; action: ActionInput }) {
  await maybeLazyAdvance(db, input.gameId);
  const { action } = input;
  const out = await db.tx(async (q) => {
    const { game, player } = await assertMember(q, input.gameId, input.userId, true);
    const stateRow = await loadStateRow(q, input.gameId);
    if (!stateRow) throw notFound('État de partie introuvable.');
    const state = rowToEngineState(stateRow);

    // Idempotence : un client_action_id déjà vu ne réapplique rien.
    if (action.client_action_id) {
      const prev = await q.query<ExistingActionEvent>(`${EVENT_SELECT} where game_id = $1 and client_action_id = $2`, [input.gameId, action.client_action_id]);
      if (prev[0]) {
        const view = await buildStateViewFromDb(q, game, player);
        const evs = prev.map((r) => ({
          seq: Number(r.seq),
          type: r.type,
          revision: Number(r.revision),
          visibility: r.visibility,
          payload: r.visibility === 'public' ? parseJson<Record<string, unknown>>(r.public_payload, {}) : {},
          created_at: toIso(r.created_at)!,
        }));
        return { result: { state: view.stateView, events: evs, idempotent: true }, events: [] as RealtimeEvent[] };
      }
    }

    const story = parseStoryContent(game.content);

    if (action.type === 'kick_player') {
      if (!player.is_host) throw forbidden('Seul l’hôte peut retirer un joueur.', 'not_host');
      if (state.status !== 'waiting' && state.status !== 'ready') throw conflict('invalid_transition', 'Un joueur ne peut être retiré que dans la salle d’attente.');
      const targetId = String(action.payload?.game_player_id ?? '');
      const target = (await q.query<PlayerRow>('select * from public.game_players where id = $1 and game_id = $2', [targetId, input.gameId]))[0];
      if (!target) throw notFound('Joueur introuvable dans cette partie.');
      if (target.is_host) throw conflict('invalid_transition', 'L’hôte ne peut pas être retiré.');
      await q.query('delete from public.game_players where id = $1', [target.id]);
      const remaining = await q.query<PlayerRow>('select * from public.game_players where game_id = $1 order by joined_at asc', [input.gameId]);
      const newStatus = recomputeLobbyStatus(state.status, remaining.length, story);
      const nextState: EngineState = { ...state, status: newStatus };
      const events: EngineEvent[] = [
        {
          type: 'player_left',
          visibility: 'public',
          payload: { player_id: target.id, pseudo: target.pseudo, players_count: remaining.length, status: newStatus, min_players: story.players.min, max_players: story.players.max },
        },
      ];
      const persisted = await persistTransition(q, input.gameId, state, nextState, events, [], { clientActionId: action.client_action_id });
      const view = await buildStateViewFromDb(q, game, player);
      return { result: { state: view.stateView, events: persisted.events }, events: toRealtime(persisted.events) };
    }

    if (action.type === 'reset_player_access') {
      if (!player.is_host) throw forbidden('Seul l’hôte peut réinitialiser un accès.', 'not_host');
      const targetId = String(action.payload?.game_player_id ?? '');
      const target = (await q.query<PlayerRow>('select * from public.game_players where id = $1 and game_id = $2', [targetId, input.gameId]))[0];
      if (!target) throw notFound('Joueur introuvable dans cette partie.');
      const newCode = generateRejoinCode();
      await q.query('update private.player_secrets set rejoin_code_hash = $2, rejoin_attempts = 0 where game_player_id = $1', [target.id, hashRejoinCode(newCode)]);
      if (!target.is_host) await q.query('update public.game_players set user_id = null where id = $1', [target.id]);
      const events: EngineEvent[] = [
        { type: 'player_access_reset', visibility: 'public', payload: { player_id: target.id, pseudo: target.pseudo } },
      ];
      const persisted = await persistTransition(q, input.gameId, state, { ...state }, events, [], { clientActionId: action.client_action_id });
      const view = await buildStateViewFromDb(q, game, player);
      return {
        result: {
          state: view.stateView,
          events: persisted.events,
          reset: { game_player_id: target.id, pseudo: target.pseudo, rejoin_code: newCode },
        },
        events: toRealtime(persisted.events),
      };
    }

    // Actions du moteur : la révision optimiste est obligatoire (sauf tick, tolérant).
    if (action.type !== 'tick') {
      if (action.revision === undefined || action.revision === null) throw conflict('revision_conflict', 'La révision est requise.');
      if (Number(action.revision) !== state.revision) {
        throw conflict('revision_conflict', 'L’état a changé : recharge la partie avant de réessayer.');
      }
    }

    const ctx = await loadEngineCtx(q, input.gameId, story);
    let engineAction: Parameters<typeof reduce>[1];
    switch (action.type) {
      case 'pause':
      case 'resume':
      case 'open_vote':
      case 'close_vote':
      case 'next_step':
      case 'mark_role_read':
      case 'tick':
      case 'cancel':
        engineAction = { type: action.type };
        break;
      case 'host_action':
        engineAction = { type: 'host_action', action: String(action.payload?.action ?? action.payload?.id ?? '') };
        break;
      default:
        throw new ApiException(400, 'unknown_action', `Type d’action inconnu : ${action.type}`);
    }
    const res = reduce(ctx, engineAction, player.id);
    if (!res.ok) mapEngineError(res.error);
    const persisted = await persistTransition(q, input.gameId, ctx.state, res.state, res.events, res.effects, { clientActionId: action.client_action_id });
    const view = await buildStateViewFromDb(q, game, player);
    return { result: { state: view.stateView, events: persisted.events }, events: toRealtime(persisted.events) };
  });
  if (out.events.length > 0) realtime.publish(input.gameId, out.events);
  return out.result;
}

export async function castVote(db: Db, input: { userId: string; gameId: string; accused_character_id: string; round?: number; client_action_id?: string }) {
  await maybeLazyAdvance(db, input.gameId);
  const out = await db.tx(async (q) => {
    const { game, player } = await assertMember(q, input.gameId, input.userId, true);
    const stateRow = await loadStateRow(q, input.gameId);
    if (!stateRow) throw notFound('État de partie introuvable.');
    const state = rowToEngineState(stateRow);
    const story = parseStoryContent(game.content);

    if (input.client_action_id) {
      const prev = await q.query<ExistingActionEvent>(`${EVENT_SELECT} where game_id = $1 and client_action_id = $2`, [input.gameId, input.client_action_id]);
      if (prev[0]) {
        const votes = await loadVotes(q, input.gameId);
        return {
          result: { ok: true, voted_count: votes.length, total_players: playingPlayers(await loadPlayers(q, input.gameId)).length, idempotent: true },
          events: [] as RealtimeEvent[],
        };
      }
    }

    const ctx = await loadEngineCtx(q, input.gameId, story);
    const res = reduce(ctx, { type: 'vote_cast', accused_character_id: input.accused_character_id }, player.id);
    if (!res.ok) mapEngineError(res.error);
    const persisted = await persistTransition(q, input.gameId, ctx.state, res.state, res.events, res.effects, { clientActionId: input.client_action_id });
    const votedCount = Number(res.response?.voted_count ?? ctx.votes.length + 1);
    const total = Number(res.response?.total_players ?? playingPlayers(ctx.players).length);
    return { result: { ok: true, voted_count: votedCount, total_players: total }, events: toRealtime(persisted.events) };
  });
  if (out.events.length > 0) realtime.publish(input.gameId, out.events);
  return out.result;
}

export async function revealNext(db: Db, input: { userId: string; gameId: string; revision: number; client_action_id?: string }) {
  await maybeLazyAdvance(db, input.gameId);
  const out = await db.tx(async (q) => {
    const { game, player } = await assertMember(q, input.gameId, input.userId, true);
    const stateRow = await loadStateRow(q, input.gameId);
    if (!stateRow) throw notFound('État de partie introuvable.');
    const state = rowToEngineState(stateRow);

    if (input.client_action_id) {
      const prev = await q.query<ExistingActionEvent>(`${EVENT_SELECT} where game_id = $1 and client_action_id = $2`, [input.gameId, input.client_action_id]);
      if (prev[0]) {
        const payload = parseJson<{ reveal_index?: number; item?: RevealItem }>(prev[0].public_payload, {});
        const index = typeof payload.reveal_index === 'number' ? payload.reveal_index + 1 : state.reveal_index;
        return {
          result: { reveal_index: index, item: payload.item ?? null, state_status: state.status, idempotent: true },
          events: [] as RealtimeEvent[],
        };
      }
    }
    if (Number(input.revision) !== state.revision) {
      throw conflict('revision_conflict', 'L’état a changé : recharge la partie avant de réessayer.');
    }
    const story = parseStoryContent(game.content);
    const ctx = await loadEngineCtx(q, input.gameId, story);
    const res = reduceReveal(ctx, player.id);
    if (!res.ok) mapEngineError(res.error);
    const persisted = await persistTransition(q, input.gameId, ctx.state, res.state, res.events, res.effects, { clientActionId: input.client_action_id });
    return {
      result: { reveal_index: res.reveal_index, item: res.item, completed: res.completed, reveal_total: revealSequenceOf(ctx).length, state: { ...res.state, revision: persisted.nextState.revision, last_seq: persisted.nextState.last_seq } },
      events: toRealtime(persisted.events),
    };
  });
  if (out.events.length > 0) realtime.publish(input.gameId, out.events);
  return out.result;
}

export async function getResults(db: Db, input: { userId: string; gameId: string }): Promise<GameResults> {
  await maybeLazyAdvance(db, input.gameId);
  return db.tx(async (q) => {
    const { game } = await assertMember(q, input.gameId, input.userId);
    const stateRow = await loadStateRow(q, input.gameId);
    const state = rowToEngineState(stateRow!);
    if (state.status !== 'completed') throw conflict('not_completed', 'La partie n’est pas encore terminée.');
    const story = parseStoryContent(game.content);
    const culprit = story.characters.find((c) => c.id === story.truth.culprit);
    const resRow = (await q.query<{ correct_count: number; total_players: number; duration_sec: number; titles: unknown; completed_at: Date | string }>('select * from public.game_results where game_id = $1', [input.gameId]))[0];
    const players = await q.query<PlayerRow>('select * from public.game_players where game_id = $1 order by joined_at asc', [input.gameId]);
    const titles = parseJson<GameResults['titles']>(resRow?.titles, []);
    const completedAt = resRow ? toIso(resRow.completed_at)! : new Date().toISOString();
    const start = state.started_at ? Date.parse(state.started_at) : Date.parse(completedAt);
    return {
      story_title: game.story_title,
      story_slug: game.story_slug,
      date: completedAt,
      correct_count: resRow?.correct_count ?? 0,
      total_players: resRow?.total_players ?? playingPlayers(await loadPlayers(q, input.gameId)).length,
      duration_sec: resRow?.duration_sec ?? Math.max(0, Math.round((Date.parse(completedAt) - start) / 1000)),
      culprit: {
        id: culprit?.id ?? story.truth.culprit,
        name: culprit?.name ?? story.truth.culprit,
        short_name: culprit?.short_name ?? story.truth.culprit,
        art: culprit?.art ?? null,
      },
      titles,
      players: players.map((p) => ({ pseudo: p.pseudo, is_host: p.is_host })),
    };
  });
}

/** Aperçu de la vérité accessible aux membres pendant revealing/completed (via private.get_reveal). */
export async function getRevealState(db: Db, input: { userId: string; gameId: string }) {
  return db.tx(async (q) => {
    await assertMember(q, input.gameId, input.userId);
    const claims = JSON.stringify({ sub: input.userId, role: 'authenticated', is_anonymous: true });
    await q.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true), set_config('request.jwt.claim.role', 'authenticated', true)`, [input.userId, claims]);
    const rows = await q.query<{ reveal: unknown }>('select private.get_reveal($1) as reveal', [input.gameId]);
    return parseJson<unknown>(rows[0]?.reveal, null);
  });
}

/** Members of a game, used by SSE and AI. */
export async function getMembership(db: Db, gameId: string, userId: string): Promise<{ game_player_id: string; is_host: boolean } | null> {
  const rows = await db.query<{ id: string; is_host: boolean; is_active: boolean }>(
    `select gp.id, gp.is_host, g.is_active from public.game_players gp join public.games g on g.id = gp.game_id where gp.game_id = $1 and gp.user_id = $2`,
    [gameId, userId],
  );
  if (!rows[0]) return null;
  return { game_player_id: rows[0].id, is_host: rows[0].is_host };
}

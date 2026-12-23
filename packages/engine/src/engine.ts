import type { EngineState, GameStatus, PublicStep } from '@jubensha/shared';
import type { Step, Story, Unlock } from '@jubensha/story';
import { buildRevealItem, computeResults, playingPlayers } from './results';
import type {
  EngineAction,
  EngineContext,
  EngineEffect,
  EngineEvent,
  EnginePlayer,
  ReduceFailure,
  ReduceResult,
  ReduceSuccess,
  RevealResult,
} from './types';

const iso = (d: Date) => d.toISOString();

function fail(status: number, code: string, message: string): ReduceFailure {
  return { ok: false, error: { status, code, message } };
}

function cloneState(state: EngineState): EngineState {
  return {
    ...state,
    flags: {
      host_actions: [...state.flags.host_actions],
      fired_events: [...state.flags.fired_events],
    },
  };
}

export function findStep(story: Story, stepId: string | null): Step | undefined {
  if (!stepId) return undefined;
  return story.steps.find((s) => s.id === stepId);
}

export function publicStep(step: Step): PublicStep {
  return {
    id: step.id,
    phase: step.phase,
    label: step.label,
    mission: step.mission,
    duration_min: step.duration_min,
  };
}

export function revealSequenceOf(ctx: EngineContext): ('culprit' | 'timeline' | 'secrets')[] {
  const step = findStep(ctx.story, ctx.state.step_id);
  if (step?.sequence && step.sequence.length > 0) return step.sequence;
  return ['culprit', 'timeline', 'secrets'];
}

/** Recalcule waiting/ready après une arrivée ou un départ (les autres statuts ne bougent pas). */
export function recomputeLobbyStatus(current: GameStatus, playersCount: number, story: Story): GameStatus {
  if (current !== 'waiting' && current !== 'ready') return current;
  return playersCount >= story.players.min && playersCount <= story.players.max ? 'ready' : 'waiting';
}

interface UnlockEnv {
  state: EngineState;
  step: Step | undefined;
  stepIndex: number;
  elapsedMin: number;
  afterMinOpen: boolean;
}

function unlockHolds(unlock: Unlock, story: Story, env: UnlockEnv): boolean {
  if ('step' in unlock) {
    const idx = story.steps.findIndex((s) => s.id === unlock.step);
    return idx >= 0 && env.stepIndex >= idx;
  }
  if ('after_min' in unlock) {
    if (env.afterMinOpen) return true;
    if (env.step?.phase === 'investigation') return env.elapsedMin >= unlock.after_min;
    return false;
  }
  if ('host_action' in unlock) return env.state.flags.host_actions.includes(unlock.host_action);
  if ('event' in unlock) return env.state.flags.fired_events.includes(unlock.event);
  if ('any' in unlock) return unlock.any.some((u) => unlockHolds(u, story, env));
  if ('all' in unlock) return unlock.all.every((u) => unlockHolds(u, story, env));
  return false;
}

function buildUnlockEnv(state: EngineState, story: Story, now: Date): UnlockEnv {
  const step = findStep(story, state.step_id);
  const stepIndex = step ? story.steps.findIndex((s) => s.id === step.id) : -1;
  let elapsedMin = 0;
  if (step?.phase === 'investigation' && state.step_started_at) {
    const ref = state.status === 'paused' && state.paused_at ? Date.parse(state.paused_at) : now.getTime();
    elapsedMin = Math.max(0, (ref - Date.parse(state.step_started_at)) / 60000);
  }
  const afterMinOpen = state.status === 'voting' || state.status === 'revealing' || state.status === 'completed';
  return { state, step, stepIndex, elapsedMin, afterMinOpen };
}

/**
 * Publie les indices dont la condition de déblocage est remplie, dans l'ordre du scénario (sort_order).
 * Les indices publics deviennent des découvertes du groupe (game_player_id NULL),
 * les indices personnels une découverte du joueur qui incarne le personnage concerné.
 */
function evaluateUnlocks(
  ctx: EngineContext,
  nextState: EngineState,
  events: EngineEvent[],
  effects: EngineEffect[],
  published: Set<string>,
  now: Date,
): void {
  const env = buildUnlockEnv(nextState, ctx.story, now);
  const playing = playingPlayers(ctx.players);
  for (const clue of ctx.story.clues) {
    if (published.has(clue.id)) continue;
    if (!unlockHolds(clue.unlock, ctx.story, env)) continue;
    const scope = clue.scope;
    if (scope === 'public') {
      published.add(clue.id);
      effects.push({ kind: 'publish_clue', clue_id: clue.id, game_player_id: null });
      events.push({
        type: 'clue_published',
        visibility: 'public',
        payload: {
          clue_id: clue.id,
          title: clue.title,
          body: clue.body,
          audience: 'public',
          scope_label: 'Pour tous',
        },
      });
    } else {
      const target = playing.find((p) => p.character_id === scope.player);
      if (!target) continue; // personnage non joué dans cette configuration : indice non distribué
      published.add(clue.id);
      effects.push({ kind: 'publish_clue', clue_id: clue.id, game_player_id: target.id });
      events.push({
        type: 'clue_published',
        visibility: 'private',
        targetPlayerId: target.id,
        payload: {},
      });
    }
  }
}

function fireDueEvents(
  ctx: EngineContext,
  nextState: EngineState,
  events: EngineEvent[],
  now: Date,
): void {
  const step = findStep(ctx.story, nextState.step_id);
  if (!step || step.phase !== 'investigation' || !nextState.step_started_at) return;
  const ref = nextState.status === 'paused' && nextState.paused_at ? Date.parse(nextState.paused_at) : now.getTime();
  const elapsedMin = (ref - Date.parse(nextState.step_started_at)) / 60000;
  for (const eventId of step.events) {
    if (nextState.flags.fired_events.includes(eventId)) continue;
    const ev = ctx.story.events.find((e) => e.id === eventId);
    if (!ev) continue;
    if (elapsedMin + 1e-9 >= ev.at_min) {
      nextState.flags.fired_events.push(eventId);
      events.push({
        type: 'event_narration',
        visibility: 'public',
        payload: { event_id: ev.id, text: ev.text, at_min: ev.at_min },
      });
    }
  }
}

function finish(
  ctx: EngineContext,
  nextState: EngineState,
  events: EngineEvent[],
  effects: EngineEffect[],
  response?: Record<string, unknown>,
): ReduceSuccess {
  if (events.length > 0) {
    nextState.revision = ctx.state.revision + 1;
    nextState.last_seq = ctx.state.last_seq + events.length;
  }
  return { ok: true, state: nextState, events, effects, response };
}

interface TransitionOpts {
  status: GameStatus;
  step: Step;
  extra?: Record<string, unknown>;
}

function transitionToStep(
  ctx: EngineContext,
  nextState: EngineState,
  opts: TransitionOpts,
  events: EngineEvent[],
  effects: EngineEffect[],
  published: Set<string>,
  now: Date,
): void {
  const { step, status } = opts;
  nextState.status = status;
  nextState.step_id = step.id;
  nextState.step_started_at = iso(now);
  nextState.paused_at = null;
  nextState.phase_ends_at =
    step.phase === 'investigation' && step.duration_min
      ? iso(new Date(now.getTime() + step.duration_min * 60_000))
      : null;

  if (step.phase === 'voting') {
    events.push({
      type: 'vote_opened',
      visibility: 'public',
      payload: {
        status,
        step: publicStep(step),
        phase_ends_at: null,
        step_started_at: nextState.step_started_at,
        voted_count: ctx.votes.length,
        total_players: playingPlayers(ctx.players).length,
        ...opts.extra,
      },
    });
  } else if (step.phase === 'reveal') {
    nextState.reveal_index = 0;
    events.push({
      type: 'phase_changed',
      visibility: 'public',
      payload: {
        status,
        step: publicStep(step),
        phase_ends_at: null,
        step_started_at: nextState.step_started_at,
        reveal_index: 0,
        reveal_total: revealSequenceOf({ ...ctx, state: nextState }).length,
        ...opts.extra,
      },
    });
  } else {
    events.push({
      type: 'phase_changed',
      visibility: 'public',
      payload: {
        status,
        step: publicStep(step),
        phase_ends_at: nextState.phase_ends_at,
        step_started_at: nextState.step_started_at,
        ...opts.extra,
      },
    });
  }
  fireDueEvents(ctx, nextState, events, now);
  evaluateUnlocks(ctx, nextState, events, effects, published, now);
}

function isHostActor(ctx: EngineContext, actorId: string): boolean {
  const actor = ctx.players.find((p) => p.id === actorId);
  return !!actor?.is_host;
}

function findActor(ctx: EngineContext, actorId: string): EnginePlayer | undefined {
  return ctx.players.find((p) => p.id === actorId);
}

function toVoting(
  ctx: EngineContext,
  nextState: EngineState,
  events: EngineEvent[],
  effects: EngineEffect[],
  published: Set<string>,
  now: Date,
): void {
  const votingStep = ctx.story.steps.find((s) => s.phase === 'voting');
  if (!votingStep) throw new Error('Étape voting introuvable dans le scénario');
  transitionToStep(ctx, nextState, { status: 'voting', step: votingStep }, events, effects, published, now);
}

function toDiscoveryOrInvestigation(
  ctx: EngineContext,
  nextState: EngineState,
  step: Step,
  events: EngineEvent[],
  effects: EngineEffect[],
  published: Set<string>,
  now: Date,
): void {
  transitionToStep(ctx, nextState, { status: 'in_progress', step }, events, effects, published, now);
}

/**
 * Fonction pure du Game Engine : reduce(state, action, story) → { state, events, effects }.
 * Aucun effet de bord : les routes API persistent le résultat dans une transaction.
 */
export function reduce(ctx: EngineContext, action: EngineAction, actorPlayerId: string): ReduceResult {
  const { state, story, now } = ctx;
  const actor = findActor(ctx, actorPlayerId);

  if (state.status === 'completed' || state.status === 'cancelled') {
    return fail(409, 'invalid_transition', 'La partie est terminée : aucune action de jeu n’est plus acceptée.');
  }

  const nextState = cloneState(state);
  const events: EngineEvent[] = [];
  const effects: EngineEffect[] = [];
  const published = new Set(ctx.publishedClues.map((p) => p.clue_id));

  switch (action.type) {
    case 'start': {
      if (!actor?.is_host) return fail(403, 'not_host', 'Seul l’hôte peut lancer la partie.');
      if (state.status === 'waiting') {
        return fail(
          409,
          'not_ready',
          `Il faut entre ${story.players.min} et ${story.players.max} joueurs pour lancer l’aventure.`,
        );
      }
      if (state.status !== 'ready') {
        return fail(409, 'invalid_transition', `Impossible de lancer depuis le statut ${state.status}.`);
      }
      const firstStep = story.steps[0];
      if (!firstStep) return fail(500, 'invalid_story', 'Le scénario ne contient aucune étape.');
      nextState.status = 'in_progress';
      nextState.started_at = iso(now);
      nextState.reveal_index = 0;
      transitionToStep(ctx, nextState, { status: 'in_progress', step: firstStep }, events, effects, published, now);
      return finish(ctx, nextState, events, effects);
    }

    case 'mark_role_read': {
      if (!actor) return fail(403, 'not_member', 'Joueur inconnu dans cette partie.');
      if (state.status !== 'in_progress') {
        return fail(409, 'invalid_transition', 'La découverte des rôles n’est pas en cours.');
      }
      const step = findStep(story, state.step_id);
      if (!step || step.phase !== 'discovery') {
        return fail(409, 'invalid_transition', 'La découverte des rôles est déjà terminée.');
      }
      if (!actor.is_playing) return fail(403, 'not_player', 'Tu ne joues pas de personnage dans cette partie.');
      if (actor.role_read) {
        return { ok: true, state: ctx.state, events: [], effects: [] };
      }
      const playersNow: EnginePlayer[] = ctx.players.map((p) => (p.id === actor.id ? { ...p, role_read: true } : p));
      const playing = playersNow.filter((p) => p.is_playing);
      const readyCount = playing.filter((p) => p.role_read).length;
      effects.push({ kind: 'mark_role_read', game_player_id: actor.id });
      events.push({
        type: 'player_ready',
        visibility: 'public',
        payload: {
          game_player_id: actor.id,
          pseudo: actor.pseudo,
          players_ready: readyCount,
          players_count: playing.length,
        },
      });
      const allRead = playing.length > 0 && playing.every((p) => p.role_read);
      if (allRead) {
        const idx = story.steps.findIndex((s) => s.id === step.id);
        const nextStep = story.steps[idx + 1];
        if (nextStep) {
          const nextCtx: EngineContext = { ...ctx, players: playersNow, state: nextState };
          toDiscoveryOrInvestigation(nextCtx, nextState, nextStep, events, effects, published, now);
        }
      }
      return finish(ctx, nextState, events, effects);
    }

    case 'tick': {
      if (state.status !== 'in_progress') {
        return { ok: true, state: ctx.state, events: [], effects: [] };
      }
      const step = findStep(story, state.step_id);
      if (!step) return { ok: true, state: ctx.state, events: [], effects: [] };
      if (step.phase === 'investigation') {
        if (nextState.phase_ends_at && now.getTime() >= Date.parse(nextState.phase_ends_at)) {
          // Les narrations dues avant la fin du temps d'enquête sont émises avant de passer à la suite.
          fireDueEvents(ctx, nextState, events, now);
          const idx = story.steps.findIndex((s) => s.id === step.id);
          const nextStep = story.steps[idx + 1];
          if (nextStep) {
            if (nextStep.phase === 'voting') {
              toVoting(ctx, nextState, events, effects, published, now);
            } else if (nextStep.phase === 'reveal') {
              transitionToStep(ctx, nextState, { status: 'revealing', step: nextStep }, events, effects, published, now);
            } else {
              toDiscoveryOrInvestigation(ctx, nextState, nextStep, events, effects, published, now);
            }
          }
        } else {
          fireDueEvents(ctx, nextState, events, now);
          evaluateUnlocks(ctx, nextState, events, effects, published, now);
        }
      }
      if (events.length === 0) return { ok: true, state: ctx.state, events: [], effects: [] };
      return finish(ctx, nextState, events, effects);
    }

    case 'host_action': {
      if (!actor?.is_host) return fail(403, 'not_host', 'Seul l’hôte peut faire cette action.');
      if (state.status !== 'in_progress') {
        return fail(409, 'invalid_transition', 'Action d’hôte disponible seulement pendant l’enquête.');
      }
      const def = story.host_actions.find((a) => a.id === action.action);
      if (!def) return fail(400, 'unknown_host_action', `Action d’hôte inconnue : ${action.action}`);
      if (nextState.flags.host_actions.includes(def.id)) {
        return { ok: true, state: ctx.state, events: [], effects: [] };
      }
      nextState.flags.host_actions.push(def.id);
      events.push({
        type: 'host_action',
        visibility: 'public',
        payload: { action: def.id, label: def.label },
      });
      evaluateUnlocks(ctx, nextState, events, effects, published, now);
      return finish(ctx, nextState, events, effects);
    }

    case 'open_vote': {
      if (!actor?.is_host) return fail(403, 'not_host', 'Seul l’hôte peut ouvrir le conseil.');
      if (state.status !== 'in_progress') {
        return fail(409, 'invalid_transition', `Impossible d’ouvrir le conseil depuis le statut ${state.status}.`);
      }
      toVoting(ctx, nextState, events, effects, published, now);
      return finish(ctx, nextState, events, effects);
    }

    case 'close_vote': {
      if (!actor?.is_host) return fail(403, 'not_host', 'Seul l’hôte peut clore le conseil.');
      if (state.status !== 'voting') {
        return fail(409, 'invalid_transition', 'Le conseil n’est pas ouvert.');
      }
      const revealStep = story.steps.find((s) => s.phase === 'reveal');
      if (!revealStep) return fail(500, 'invalid_story', 'Étape de révélation introuvable dans le scénario.');
      transitionToStep(ctx, nextState, { status: 'revealing', step: revealStep }, events, effects, published, now);
      return finish(ctx, nextState, events, effects);
    }

    case 'next_step': {
      if (!actor?.is_host) return fail(403, 'not_host', 'Seul l’hôte peut passer à la suite.');
      if (state.status === 'in_progress') {
        toVoting(ctx, nextState, events, effects, published, now);
        return finish(ctx, nextState, events, effects);
      }
      if (state.status === 'voting') {
        const revealStep = story.steps.find((s) => s.phase === 'reveal');
        if (!revealStep) return fail(500, 'invalid_story', 'Étape de révélation introuvable dans le scénario.');
        transitionToStep(ctx, nextState, { status: 'revealing', step: revealStep }, events, effects, published, now);
        return finish(ctx, nextState, events, effects);
      }
      return fail(409, 'invalid_transition', `Aucune étape suivante depuis le statut ${state.status}.`);
    }

    case 'pause': {
      if (!actor?.is_host) return fail(403, 'not_host', 'Seul l’hôte peut mettre en pause.');
      if (state.status !== 'in_progress') {
        return fail(409, 'invalid_transition', 'La partie n’est pas en cours.');
      }
      nextState.status = 'paused';
      nextState.paused_at = iso(now);
      events.push({
        type: 'game_paused',
        visibility: 'public',
        payload: { status: 'paused', paused_at: nextState.paused_at },
      });
      return finish(ctx, nextState, events, effects);
    }

    case 'resume': {
      if (!actor?.is_host) return fail(403, 'not_host', 'Seul l’hôte peut reprendre la partie.');
      if (state.status !== 'paused') {
        return fail(409, 'invalid_transition', 'La partie n’est pas en pause.');
      }
      const pausedAt = state.paused_at ? Date.parse(state.paused_at) : now.getTime();
      const delta = Math.max(0, now.getTime() - pausedAt);
      if (nextState.step_started_at) {
        nextState.step_started_at = iso(new Date(Date.parse(nextState.step_started_at) + delta));
      }
      if (nextState.phase_ends_at) {
        nextState.phase_ends_at = iso(new Date(Date.parse(nextState.phase_ends_at) + delta));
      }
      nextState.paused_at = null;
      nextState.status = 'in_progress';
      events.push({
        type: 'game_resumed',
        visibility: 'public',
        payload: { status: 'in_progress', phase_ends_at: nextState.phase_ends_at },
      });
      return finish(ctx, nextState, events, effects);
    }

    case 'cancel': {
      if (!actor?.is_host) return fail(403, 'not_host', 'Seul l’hôte peut annuler la partie.');
      nextState.status = 'cancelled';
      nextState.phase_ends_at = null;
      nextState.paused_at = null;
      events.push({
        type: 'game_cancelled',
        visibility: 'public',
        payload: { status: 'cancelled' },
      });
      return finish(ctx, nextState, events, effects);
    }

    case 'vote_cast': {
      if (!actor) return fail(403, 'not_member', 'Joueur inconnu dans cette partie.');
      if (!actor.is_playing) return fail(403, 'not_player', 'Tu ne joues pas de personnage dans cette partie.');
      if (state.status !== 'voting') {
        return fail(409, 'not_voting', 'Le conseil n’est pas ouvert : impossible de voter maintenant.');
      }
      const accused = story.characters.find((c) => c.id === action.accused_character_id);
      if (!accused) return fail(400, 'invalid_option', 'Personnage inconnu.');
      if (actor.character_id && actor.character_id === accused.id) {
        return fail(400, 'invalid_option', 'Tu ne peux pas voter contre ton propre personnage.');
      }
      if (ctx.votes.some((v) => v.voter_player_id === actor.id)) {
        return fail(409, 'already_voted', 'Tu as déjà voté. Ton vote ne peut plus changer.');
      }
      effects.push({
        kind: 'insert_vote',
        voter_player_id: actor.id,
        accused_character_id: accused.id,
      });
      const totalPlayers = playingPlayers(ctx.players).length;
      const votedCount = ctx.votes.length + 1;
      events.push({
        type: 'vote_cast',
        visibility: 'public',
        payload: { voted_count: votedCount, total_players: totalPlayers },
      });
      if (votedCount >= totalPlayers) {
        const revealStep = story.steps.find((s) => s.phase === 'reveal');
        if (!revealStep) return fail(500, 'invalid_story', 'Étape de révélation introuvable dans le scénario.');
        transitionToStep(ctx, nextState, { status: 'revealing', step: revealStep }, events, effects, published, now);
      }
      return finish(ctx, nextState, events, effects, {
        voted_count: votedCount,
        total_players: totalPlayers,
      });
    }

    default:
      return fail(400, 'unknown_action', 'Type d’action inconnu.');
  }
}

/** Avance la révélation d'un cran (hôte uniquement) et termine la partie à la dernière révélation. */
export function reduceReveal(ctx: EngineContext, actorPlayerId: string): RevealResult {
  const { state, story, now } = ctx;
  const actor = findActor(ctx, actorPlayerId);
  if (!actor?.is_host) return fail(403, 'not_host', 'Seul l’hôte peut révéler la vérité.');
  if (state.status !== 'revealing') {
    return fail(409, 'not_revealing', 'La partie n’est pas en phase de révélation.');
  }
  const step = findStep(story, state.step_id) ?? story.steps.find((s) => s.phase === 'reveal');
  const sequence = step?.sequence && step.sequence.length > 0 ? step.sequence : (['culprit', 'timeline', 'secrets'] as const);
  const index = state.reveal_index;
  if (index >= sequence.length) {
    return fail(409, 'invalid_transition', 'Toute la vérité a déjà été révélée.');
  }
  const kind = sequence[index];
  const item = buildRevealItem(story, ctx, kind);
  const nextState = cloneState(state);
  nextState.reveal_index = index + 1;
  const events: EngineEvent[] = [];
  const effects: EngineEffect[] = [];
  events.push({
    type: 'reveal_step',
    visibility: 'public',
    payload: { reveal_index: index, item },
  });
  const completed = nextState.reveal_index >= sequence.length;
  if (completed) {
    nextState.status = 'completed';
    nextState.phase_ends_at = null;
    nextState.paused_at = null;
    events.push({
      type: 'game_completed',
      visibility: 'public',
      payload: { completed_at: iso(now), reveal_total: sequence.length },
    });
    effects.push({ kind: 'save_results', results: computeResults(ctx, now) });
  }
  const res = finish(ctx, nextState, events, effects);
  return {
    ok: true,
    state: res.state,
    events: res.events,
    effects: res.effects,
    item,
    reveal_index: index + 1,
    completed,
  };
}

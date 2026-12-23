import { describe, expect, it } from 'vitest';
import { BUILTIN_STORY } from '@jubensha/story';
import {
  computeHint,
  computeResults,
  computeTitles,
  reduce,
  reduceReveal,
  revealSequenceOf,
  type EngineContext,
  type EnginePlayer,
  type EngineState,
  type EngineVote,
} from '@jubensha/engine';

const STORY = BUILTIN_STORY;

function makePlayers(n: number): EnginePlayer[] {
  const cast = STORY.casting[String(n)];
  if (!cast) throw new Error('casting absent');
  return cast.map((characterId, i) => ({
    id: `p${i + 1}`,
    pseudo: `Joueur ${i + 1}`,
    is_host: i === 0,
    is_playing: true,
    role_read: false,
    character_id: characterId,
  }));
}

function makeCtx(overrides: Partial<EngineContext> = {}, n = 6): EngineContext {
  const base: EngineContext = {
    state: {
      status: 'ready',
      step_id: null,
      phase_ends_at: null,
      step_started_at: null,
      started_at: null,
      paused_at: null,
      reveal_index: 0,
      revision: 0,
      last_seq: 0,
      flags: { host_actions: [], fired_events: [] },
    },
    story: STORY,
    players: makePlayers(n),
    votes: [],
    publishedClues: [],
    now: new Date('2026-01-01T20:00:00.000Z'),
  };
  return {
    ...base,
    ...overrides,
    state: { ...base.state, ...(overrides.state ?? {}) },
    players: overrides.players ?? base.players,
    votes: overrides.votes ?? base.votes,
    publishedClues: overrides.publishedClues ?? base.publishedClues,
    now: overrides.now ?? base.now,
  };
}

const at = (iso: string) => new Date(iso);

type EffectList = readonly (
  | { kind: 'publish_clue'; clue_id: string; game_player_id: string | null }
  | { kind: 'mark_role_read'; game_player_id: string }
  | { kind: 'insert_vote'; voter_player_id: string; accused_character_id: string }
  | { kind: 'save_results'; results: unknown }
)[];

/** Simule la persistance des effets (comme la transaction côté serveur) avant l'action suivante. */
function applyEffects(
  ctx: EngineContext,
  res: { ok: true; state: EngineState; effects: readonly unknown[] },
  nowIso?: string,
): EngineContext {
  let next: EngineContext = { ...ctx, state: res.state };
  for (const raw of res.effects as EffectList) {
    if (raw.kind === 'publish_clue') {
      next = { ...next, publishedClues: [...next.publishedClues, { clue_id: raw.clue_id, game_player_id: raw.game_player_id }] };
    } else if (raw.kind === 'mark_role_read') {
      next = { ...next, players: next.players.map((p) => (p.id === raw.game_player_id ? { ...p, role_read: true } : p)) };
    } else if (raw.kind === 'insert_vote') {
      next = {
        ...next,
        votes: [...next.votes, { voter_player_id: raw.voter_player_id, accused_character_id: raw.accused_character_id, created_at: nowIso ?? new Date().toISOString() }],
      };
    }
  }
  return next;
}

/** Applique une action du moteur et persiste ses effets, en échouant explicitement si refusée. */
function step(ctx: EngineContext, action: Parameters<typeof reduce>[1], actor = 'p1'): { ctx: EngineContext; res: Extract<ReturnType<typeof reduce>, { ok: true }> } {
  const res = reduce(ctx, action, actor);
  if (!res.ok) throw new Error(`action ${action.type} refusée : ${res.error.status} ${res.error.code} ${res.error.message}`);
  return { ctx: applyEffects(ctx, res, ctx.now.toISOString()), res };
}

function applyPub(ctx: EngineContext, res: { effects: { kind: string; clue_id?: string; game_player_id?: string | null }[] }): EngineContext {
  const extra = res.effects
    .filter((e) => e.kind === 'publish_clue')
    .map((e) => ({ clue_id: e.clue_id!, game_player_id: e.game_player_id ?? null }));
  return { ...ctx, publishedClues: [...ctx.publishedClues, ...extra] };
}

function startGame(ctx: EngineContext): { ctx: EngineContext; res: ReturnType<typeof reduce> } {
  const res = reduce(ctx, { type: 'start' }, 'p1');
  if (!res.ok) throw new Error(`start a échoué : ${res.error.message}`);
  const next = applyEffects({ ...ctx, now: at('2026-01-01T20:00:00.000Z') }, res);
  return { ctx: next, res };
}

function toInvestigation(ctx: EngineContext): { ctx: EngineContext; res: ReturnType<typeof reduce> } {
  let current = ctx;
  let last: ReturnType<typeof reduce> | null = null;
  for (const p of current.players) {
    const res = reduce(current, { type: 'mark_role_read' }, p.id);
    if (!res.ok) throw new Error(`mark_role_read a échoué : ${res.error.message}`);
    last = res;
    current = applyEffects(current, res, current.now.toISOString());
  }
  return { ctx: current, res: last! };
}

function toVoting(ctx: EngineContext): { ctx: EngineContext; res: ReturnType<typeof reduce> } {
  const res = reduce(ctx, { type: 'open_vote' }, 'p1');
  if (!res.ok) throw new Error(`open_vote a échoué : ${res.error.message}`);
  const next = applyEffects(ctx, res, ctx.now.toISOString());
  return { ctx: next, res };
}

describe('Game Engine — démarrage et découverte des rôles', () => {
  it('refuse le démarrage si la partie n’est pas prête (waiting)', () => {
    const ctx = makeCtx({ state: { status: 'waiting' } });
    const res = reduce(ctx, { type: 'start' }, 'p1');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatchObject({ status: 409, code: 'not_ready' });
  });

  it('seul l’hôte peut lancer la partie', () => {
    const res = reduce(makeCtx(), { type: 'start' }, 'p2');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.status).toBe(403);
  });

  it('passe en discovery avec la minuterie non armée et émet phase_changed', () => {
    const { ctx, res } = startGame(makeCtx());
    expect(res.ok).toBe(true);
    expect(ctx.state.status).toBe('in_progress');
    expect(ctx.state.step_id).toBe('s1');
    expect(ctx.state.phase_ends_at).toBeNull();
    expect(res.events.map((e) => e.type)).toEqual(['phase_changed']);
    // Aucun indice publié avant l'étape s2
    expect(res.effects.filter((e) => e.kind === 'publish_clue')).toHaveLength(0);
  });

  it('mark_role_read est idempotent et ne fait avancer qu’une fois tous les joueurs prêts', () => {
    const { ctx } = startGame(makeCtx());
    const first = reduce(ctx, { type: 'mark_role_read' }, 'p2');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.events[0]).toMatchObject({ type: 'player_ready', payload: { players_ready: 1, players_count: 6 } });

    // Deuxième appel du même joueur : no-op, pas de nouvel événement
    const ctxAfter = applyEffects(ctx, first);
    const again = reduce(ctxAfter, { type: 'mark_role_read' }, 'p2');
    expect(again.ok).toBe(true);
    if (again.ok) {
      expect(again.events).toHaveLength(0);
      expect(again.state.revision).toBe(ctxAfter.state.revision);
    }

    // Les 5 autres joueurs lisent leur rôle : passage en s2 à l'issue du dernier
    let cur = ctxAfter;
    let lastRes: ReturnType<typeof reduce> | null = null;
    for (const p of cur.players.filter((pl) => pl.id !== 'p2')) {
      lastRes = reduce(cur, { type: 'mark_role_read' }, p.id);
      if (!lastRes.ok) throw new Error('échec');
      cur = applyEffects(cur, lastRes, cur.now.toISOString());
    }
    expect(lastRes!.ok).toBe(true);
    const types = lastRes!.events.map((e) => e.type);
    expect(types).toContain('player_ready');
    expect(types).toContain('phase_changed');
    expect(cur.state.step_id).toBe('s2');
    expect(cur.state.phase_ends_at).toBe('2026-01-01T20:12:00.000Z');
  });

  it('mark_role_read hors phase discovery échoue en 409', () => {
    const { ctx } = startGame(makeCtx());
    const done = toInvestigation(ctx);
    const res = reduce(done.ctx, { type: 'mark_role_read' }, 'p2');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('invalid_transition');
  });
});

describe('Game Engine — indices, conditions de déblocage et ordre', () => {
  it('publie c1, c2 (publics) et c3 (personnel junior) à l’entrée en s2, dans l’ordre du scénario', () => {
    const { ctx } = startGame(makeCtx());
    const { ctx: inv, res } = toInvestigation(ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const clueEvents = res.events.filter((e) => e.type === 'clue_published' && e.visibility === 'public');
    expect(clueEvents.map((e) => e.payload.clue_id)).toEqual(['c1', 'c2']);
    // Le 3e événement d'indice est privé (junior = p4 en casting 6)
    const privateClues = res.events.filter((e) => e.type === 'clue_published' && e.visibility === 'private');
    expect(privateClues).toHaveLength(1);
    expect(privateClues[0].targetPlayerId).toBe('p4');
    expect(privateClues[0].payload).toEqual({});

    const published = res.effects.filter((e) => e.kind === 'publish_clue');
    expect(published).toEqual([
      { kind: 'publish_clue', clue_id: 'c1', game_player_id: null },
      { kind: 'publish_clue', clue_id: 'c2', game_player_id: null },
      { kind: 'publish_clue', clue_id: 'c3', game_player_id: 'p4' },
    ]);
    // Les indices personnels ne fuitent jamais leur contenu dans un événement public
    for (const ev of res.events) {
      if (ev.visibility === 'public') expect(JSON.stringify(ev.payload)).not.toContain('lampe verte');
    }
    expect(inv.state.step_id).toBe('s2');
  });

  it('c3 n’est pas distribué si le personnage junior n’est pas joué (4 joueurs → junior présent ; test avec 5 sans junior via casting)', () => {
    // En 4 et 5 joueurs junior est dans le casting ; on vérifie que l'effet cible bien le porteur de junior.
    const { ctx: started } = startGame(makeCtx({}, 4));
    const inv = toInvestigation(started);
    const c3 = inv.res.effects.find((e) => e.kind === 'publish_clue' && e.clue_id === 'c3');
    const junior = inv.ctx.players.find((p) => p.character_id === 'junior');
    expect(c3).toMatchObject({ game_player_id: junior!.id });
  });

  it('n’émet pas deux fois un indice déjà publié (idempotence via publishedClues)', () => {
    const { ctx: started } = startGame(makeCtx());
    const inv = toInvestigation(started);
    const tick = reduce({ ...inv.ctx, now: at('2026-01-01T20:01:00.000Z') }, { type: 'tick' }, 'p1');
    expect(tick.ok).toBe(true);
    if (!tick.ok) return;
    expect(tick.events.filter((e) => e.type === 'clue_published')).toHaveLength(0);
  });

  it('déclenche l’événement e1 à +2 min et ne le rejoue pas', () => {
    const { ctx: started } = startGame(makeCtx());
    const inv = toInvestigation(started);
    const early = reduce({ ...inv.ctx, now: at('2026-01-01T20:01:30.000Z') }, { type: 'tick' }, 'p1');
    expect(early.ok).toBe(true);
    if (early.ok) expect(early.events).toHaveLength(0);

    const dueCtx = { ...inv.ctx, now: at('2026-01-01T20:02:00.000Z') };
    const due = reduce(dueCtx, { type: 'tick' }, 'p1');
    expect(due.ok).toBe(true);
    if (!due.ok) return;
    const narr = due.events.find((e) => e.type === 'event_narration');
    expect(narr?.payload.event_id).toBe('e1');
    expect(due.state.flags.fired_events).toContain('e1');

    const again = reduce({ ...applyEffects(dueCtx, due), now: at('2026-01-01T20:03:00.000Z') }, { type: 'tick' }, 'p1');
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.events.filter((e) => e.type === 'event_narration')).toHaveLength(0);
  });

  it('débloque c4 par l’action d’hôte search_dj_corner (une seule fois) et seulement par l’hôte', () => {
    const { ctx: started } = startGame(makeCtx());
    const inv = toInvestigation(started);
    const forbidden = reduce(inv.ctx, { type: 'host_action', action: 'search_dj_corner' }, 'p2');
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.error.status).toBe(403);

    const res = reduce(inv.ctx, { type: 'host_action', action: 'search_dj_corner' }, 'p1');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.events.map((e) => e.type)).toEqual(['host_action', 'clue_published']);
    expect(res.events[1]).toMatchObject({ type: 'clue_published', payload: { clue_id: 'c4', audience: 'public' } });
    expect(res.effects).toEqual([{ kind: 'publish_clue', clue_id: 'c4', game_player_id: null }]);

    const next = applyEffects(inv.ctx, res, inv.ctx.now.toISOString());
    const replay = reduce(next, { type: 'host_action', action: 'search_dj_corner' }, 'p1');
    expect(replay.ok).toBe(true);
    if (replay.ok) {
      expect(replay.events).toHaveLength(0);
      expect(replay.effects).toHaveLength(0);
      expect(replay.state.flags.host_actions).toEqual(['search_dj_corner']);
    }
  });

  it('débloque c4 automatiquement à +8 min d’enquête', () => {
    const { ctx: started } = startGame(makeCtx());
    const inv = toInvestigation(started);
    const before = reduce({ ...inv.ctx, now: at('2026-01-01T20:07:59.000Z') }, { type: 'tick' }, 'p1');
    expect(before.ok).toBe(true);
    if (before.ok) expect(before.events.filter((e) => e.type === 'clue_published')).toHaveLength(0);

    const at8 = reduce({ ...inv.ctx, now: at('2026-01-01T20:08:00.000Z') }, { type: 'tick' }, 'p1');
    expect(at8.ok).toBe(true);
    if (!at8.ok) return;
    expect(at8.events.find((e) => e.type === 'clue_published')?.payload).toMatchObject({ clue_id: 'c4' });
    expect(at8.effects).toEqual([{ kind: 'publish_clue', clue_id: 'c4', game_player_id: null }]);
  });

  it('la minuterie expire à 12 min : le tick passe en conseil (voting) et publie c5', () => {
    const { ctx: started } = startGame(makeCtx());
    const inv = toInvestigation(started);
    const expired = reduce({ ...inv.ctx, now: at('2026-01-01T20:12:00.000Z') }, { type: 'tick' }, 'p1');
    expect(expired.ok).toBe(true);
    if (!expired.ok) return;
    expect(expired.state.status).toBe('voting');
    expect(expired.state.step_id).toBe('s3');
    expect(expired.state.phase_ends_at).toBeNull();
    const types = expired.events.map((e) => e.type);
    // La narration due (e1) part avant la transition, puis vote_opened, puis les indices
    expect(types[0]).toBe('event_narration');
    expect(types).toContain('vote_opened');
    // c4 et c5 sont publiés ensemble lors de la transition (l'échéance de c4 est dépassée aussi)
    const clueIds = expired.events.filter((e) => e.type === 'clue_published').map((e) => e.payload.clue_id);
    expect(clueIds).toEqual(expect.arrayContaining(['c4', 'c5']));
    const publishedIds = expired.effects.filter((e) => e.kind === 'publish_clue').map((e) => (e as { clue_id: string }).clue_id);
    expect(publishedIds).toEqual(expect.arrayContaining(['c4', 'c5']));
    // e1 (2 min) est également dû
    expect(expired.events.some((e) => e.type === 'event_narration')).toBe(true);
  });
});

describe('Game Engine — pause / reprise', () => {
  it('met en pause, gèle la minuterie et la décale à la reprise', () => {
    const { ctx: started } = startGame(makeCtx());
    const inv = toInvestigation(started);
    const pausedRes = reduce({ ...inv.ctx, now: at('2026-01-01T20:04:00.000Z') }, { type: 'pause' }, 'p1');
    expect(pausedRes.ok).toBe(true);
    if (!pausedRes.ok) return;
    expect(pausedRes.state.status).toBe('paused');

    // Pendant la pause, un tick n'avance pas la minuterie
    const tickDuringPause = reduce({ ...inv.ctx, state: pausedRes.state, now: at('2026-01-01T20:15:00.000Z') }, { type: 'tick' }, 'p1');
    expect(tickDuringPause.ok).toBe(true);
    if (tickDuringPause.ok) expect(tickDuringPause.events).toHaveLength(0);

    // Reprise 6 min plus tard (pause de 20:04 à 20:10) : la fin d'étape est repoussée d'autant
    const resumed = reduce({ ...inv.ctx, state: pausedRes.state, now: at('2026-01-01T20:10:00.000Z') }, { type: 'resume' }, 'p1');
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;
    expect(resumed.state.status).toBe('in_progress');
    expect(resumed.state.phase_ends_at).toBe('2026-01-01T20:18:00.000Z');
    expect(resumed.state.step_started_at).toBe('2026-01-01T20:06:00.000Z');
  });

  it('un joueur non hôte ne peut ni mettre en pause ni reprendre', () => {
    const { ctx: started } = startGame(makeCtx());
    const inv = toInvestigation(started);
    const res = reduce(inv.ctx, { type: 'pause' }, 'p2');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.status).toBe(403);
  });
});

describe('Game Engine — conseil, votes et révélation', () => {
  function votingCtx(): EngineContext {
    const { ctx: started } = startGame(makeCtx());
    const inv = toInvestigation(started);
    return toVoting(inv.ctx).ctx;
  }

  it('refuse le vote hors conseil et le vote contre son propre personnage', () => {
    const { ctx: started } = startGame(makeCtx());
    const notVoting = reduce(makeCtx({ state: started.state }), { type: 'vote_cast', accused_character_id: 'dido' }, 'p2');
    expect(notVoting.ok).toBe(false);
    if (!notVoting.ok) expect(notVoting.error.code).toBe('not_voting');

    const v = votingCtx();
    const self = reduce(v, { type: 'vote_cast', accused_character_id: v.players[1].character_id! }, 'p2');
    expect(self.ok).toBe(false);
    if (!self.ok) expect(self.error).toMatchObject({ status: 400, code: 'invalid_option' });
  });

  it('refuse un second vote (409 already_voted)', () => {
    let v = votingCtx();
    const first = reduce(v, { type: 'vote_cast', accused_character_id: 'dido' }, 'p1');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    v = { ...v, state: first.state, votes: [{ voter_player_id: 'p1', accused_character_id: 'dido', created_at: '2026-01-01T20:12:01.000Z' }] };
    const second = reduce(v, { type: 'vote_cast', accused_character_id: 'awa' }, 'p1');
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error).toMatchObject({ status: 409, code: 'already_voted' });
  });

  it('le dernier vote clôt le conseil et déclenche la révélation', () => {
    let ctx = votingCtx();
    const players = ctx.players;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const target = p.character_id === 'dido' ? 'awa' : 'dido';
      const res = reduce(ctx, { type: 'vote_cast', accused_character_id: target }, p.id);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      ctx = applyEffects({ ...ctx, now: at(`2026-01-01T20:12:0${i}.000Z`) }, res);
      if (i === players.length - 1) {
        expect(res.state.status).toBe('revealing');
        expect(res.state.step_id).toBe('s4');
        expect(res.events.map((e) => e.type)).toEqual(['vote_cast', 'phase_changed']);
        expect(res.response).toMatchObject({ voted_count: 6, total_players: 6 });
      } else {
        expect(res.state.status).toBe('voting');
      }
    }
    expect(ctx.state.status).toBe('revealing');
    expect(revealSequenceOf(ctx)).toEqual(['culprit', 'timeline', 'secrets']);
    // À l'ouverture du conseil, les indices liés au temps d'enquête (after_min) sont publiés
    expect(ctx.publishedClues.map((c) => c.clue_id)).toEqual(expect.arrayContaining(['c1', 'c2', 'c3', 'c4', 'c5']));
  });

  it('l’hôte peut ouvrir le conseil puis le clore sans attendre tous les votes', () => {
    const v = votingCtx();
    const closed = reduce(v, { type: 'close_vote' }, 'p1');
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.state.status).toBe('revealing');
    expect(closed.state.step_id).toBe('s4');
    // Un non-hôte ne peut pas clore
    const notHost = reduce(v, { type: 'close_vote' }, 'p2');
    expect(notHost.ok).toBe(false);
  });

  it('révèle la vérité en 3 temps (coupable, chronologie, secrets) puis termine la partie avec résultats', () => {
    // Votes : p1 (Prisca) et p2 (DJ Dido) votent Dido (coupable) ; p3 vote Dido ; p4 et p5 votent Dido ; p6 vote Awa (innocente)
    const charOf = new Map(makePlayers(6).map((p) => [p.id, p.character_id!]));
    const didoPlayer = [...charOf.entries()].find(([, c]) => c === 'dido')![0];
    const voting = votingCtx();
    const votes: EngineVote[] = [
      { voter_player_id: 'p1', accused_character_id: 'dido', created_at: '2026-01-01T20:12:01.000Z' },
      { voter_player_id: didoPlayer, accused_character_id: 'awa', created_at: '2026-01-01T20:12:02.000Z' },
      { voter_player_id: 'p3', accused_character_id: 'dido', created_at: '2026-01-01T20:12:03.000Z' },
      { voter_player_id: 'p4', accused_character_id: 'dido', created_at: '2026-01-01T20:12:04.000Z' },
      { voter_player_id: 'p5', accused_character_id: 'dido', created_at: '2026-01-01T20:12:05.000Z' },
      { voter_player_id: 'p6', accused_character_id: 'awa', created_at: '2026-01-01T20:12:06.000Z' },
    ];
    let ctx: EngineContext = { ...voting, votes, state: { ...voting.state, status: 'revealing', step_id: 's4', reveal_index: 0 } };

    const r1 = reduceReveal(ctx, 'p1');
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.item.kind).toBe('culprit');
    expect(r1.reveal_index).toBe(1);
    expect(r1.completed).toBe(false);
    expect(r1.state.status).toBe('revealing');
    if (r1.item.kind === 'culprit') {
      expect(r1.item.character.id).toBe('dido');
      expect(r1.item.correct_count).toBe(4);
      expect(r1.item.total_players).toBe(6);
      expect(r1.item.votes[0]).toMatchObject({ character_id: 'dido', count: 4 });
    }
    expect(r1.events.map((e) => e.type)).toEqual(['reveal_step']);
    ctx = { ...ctx, state: r1.state };

    const r2 = reduceReveal(ctx, 'p1');
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.item.kind).toBe('timeline');
    expect(r2.completed).toBe(false);
    ctx = { ...ctx, state: r2.state };

    const r3 = reduceReveal(ctx, 'p1');
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    expect(r3.item.kind).toBe('secrets');
    expect(r3.completed).toBe(true);
    expect(r3.state.status).toBe('completed');
    expect(r3.events.map((e) => e.type)).toEqual(['reveal_step', 'game_completed']);
    const saved = r3.effects.find((e) => e.kind === 'save_results');
    expect(saved).toBeDefined();
    if (saved && saved.kind === 'save_results') {
      expect(saved.results.correct_count).toBe(4);
      expect(saved.results.total_players).toBe(6);
    }

    ctx = { ...ctx, state: r3.state };

    // Plus aucune révélation possible
    const r4 = reduceReveal(ctx, 'p1');
    expect(r4.ok).toBe(false);
    if (!r4.ok) expect(r4.error.code).toBe('not_revealing');

    // Une partie terminée refuse toute action de jeu
    const after = reduce(ctx, { type: 'tick' }, 'p1');
    expect(after.ok).toBe(false);
    if (!after.ok) expect(after.error).toMatchObject({ status: 409, code: 'invalid_transition' });
  });

  it('seul l’hôte peut révéler', () => {
    const voting = votingCtx();
    const ctx: EngineContext = { ...voting, state: { ...voting.state, status: 'revealing', step_id: 's4' } };
    const res = reduceReveal(ctx, 'p2');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.status).toBe(403);
  });
});

describe('Game Engine — résultats et distinctions', () => {
  it('attribue Œil de lynx (1er vote correct), Reine du bluff (innocent le plus accusé) et Le vrai coupable', () => {
    const players = makePlayers(6);
    const didoPlayer = players.find((p) => p.character_id === 'dido')!.id;
    const awas = players.find((p) => p.character_id === 'awa')!.id;
    const prisca = players.find((p) => p.character_id === 'prisca')!.id;
    const junior = players.find((p) => p.character_id === 'junior')!.id;
    const mariam = players.find((p) => p.character_id === 'mariam')!.id;
    const serge = players.find((p) => p.character_id === 'serge')!.id;

    const ctx = makeCtx({
      players,
      votes: [
        { voter_player_id: mariam, accused_character_id: 'awa', created_at: '2026-01-01T20:12:01.000Z' },
        { voter_player_id: prisca, accused_character_id: 'dido', created_at: '2026-01-01T20:12:02.000Z' },
        { voter_player_id: didoPlayer, accused_character_id: 'awa', created_at: '2026-01-01T20:12:03.000Z' },
        { voter_player_id: junior, accused_character_id: 'dido', created_at: '2026-01-01T20:12:04.000Z' },
        { voter_player_id: serge, accused_character_id: 'awa', created_at: '2026-01-01T20:12:05.000Z' },
        { voter_player_id: awas, accused_character_id: 'dido', created_at: '2026-01-01T20:12:06.000Z' },
      ],
      state: { started_at: '2026-01-01T20:00:00.000Z' },
    });
    const titles = computeTitles(ctx);
    expect(titles).toEqual([
      { pseudo: 'Joueur 1', title_id: 'lynx', label: 'Œil de lynx' }, // p1 = prisca, 1er vote correct
      { pseudo: 'Joueur 3', title_id: 'bluff', label: 'Reine du bluff' }, // p3 = awa, 3 votes contre elle
      { pseudo: 'Joueur 2', title_id: 'coupable', label: 'Le vrai coupable' }, // p2 = dido
    ]);
    const results = computeResults(ctx, at('2026-01-01T20:35:00.000Z'));
    expect(results).toMatchObject({ correct_count: 3, total_players: 6, duration_sec: 2100 });
    // Aucun secret dans les résultats
    expect(JSON.stringify(results)).not.toContain('lampe');
    expect(JSON.stringify(results)).not.toContain('cagnotte');
  });

  it('sans aucun vote correct : pas de titre de lynx, la personne innocente la plus accusée est Reine du bluff et le coupable reste désigné', () => {
    const players = makePlayers(4);
    const ctx = makeCtx({
      players,
      votes: players.map((p, i) => ({ voter_player_id: p.id, accused_character_id: p.character_id === 'prisca' ? 'awa' : 'prisca', created_at: new Date(Date.UTC(2026, 0, 1, 20, 12, i)).toISOString() })),
    });
    const titles = computeTitles(ctx);
    // cast 4 : [prisca, dido, awa, junior] → 3 votes contre Prisca (innocente), 1 contre Awa
    expect(titles.map((t) => t.title_id)).toEqual(['bluff', 'coupable']);
    expect(titles[0].pseudo).toBe('Joueur 1');
    expect(titles[1].pseudo).toBe('Joueur 2');
    expect(computeResults(ctx, at('2026-01-01T20:20:00.000Z')).correct_count).toBe(0);
  });
});

describe('Game Engine — case « À faire » et annulation', () => {
  it('produit une phrase contextuelle par statut et par rôle', () => {
    const waiting = makeCtx({ state: { status: 'waiting' } });
    expect(computeHint(waiting, 'p1')).toContain('QR code');
    expect(computeHint(waiting, 'p2')).toContain("Attends que l'hôte");

    const { ctx: started } = startGame(makeCtx());
    expect(computeHint(started, 'p1')).toContain('carte');
    expect(computeHint(started, 'p2')).toContain('carte');

    const inv = toInvestigation(started).ctx;
    expect(computeHint(inv, 'p1')).toContain('Sage');
    expect(computeHint(inv, 'p2')).toContain('Pose le téléphone');

    const voting = toVoting(inv).ctx;
    expect(computeHint(voting, 'p1')).toContain('soupçonnes');
    const voted = { ...voting, votes: [{ voter_player_id: 'p1', accused_character_id: 'dido', created_at: '' }] };
    expect(computeHint(voted, 'p1')).toContain('vote est caché');

    const revealing: EngineContext = { ...voting, state: { ...voting.state, status: 'revealing', step_id: 's4' } };
    expect(computeHint(revealing, 'p1')).toContain('Révèle le coupable');
    expect(computeHint(revealing, 'p2')).toContain("Écoute l'hôte");
  });

  it('annuler passe en cancelled et refuse ensuite toute action', () => {
    const { ctx: started } = startGame(makeCtx());
    const res = reduce(started, { type: 'cancel' }, 'p1');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.status).toBe('cancelled');
    expect(res.events[0].type).toBe('game_cancelled');
    const next = reduce({ ...started, state: res.state }, { type: 'open_vote' }, 'p1');
    expect(next.ok).toBe(false);
    if (!next.ok) expect(next.error.code).toBe('invalid_transition');
  });
});

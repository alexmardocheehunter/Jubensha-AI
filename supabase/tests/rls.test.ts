import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Db, Queryable } from '../../server/lib/db';
import { setDb } from '../../server/lib/db';
import { createTestDb, newUser, setupGame, enterInvestigation, openVoting, type TestGame } from '../../tests/helpers/app';
import { applyAction, castVote, getMyRole, getGameSnapshot, revealNext } from '../../server/services/games';
import { askGm } from '../../server/lib/gm/ask';

let db: Db;

interface AsUserOpts {
  /** Par défaut true : session invité anonyme (auth.jwt()->>'is_anonymous' = 'true'). */
  anonymous?: boolean;
  /** Topic Realtime courant (realtime.topic()). */
  topic?: string;
}

/** Exécute une requête en tant qu'utilisateur `authenticated` soumis à la RLS (équivalent PostgREST/Supabase). */
async function asUser<T>(userId: string, fn: (q: Queryable) => Promise<T>, opts: AsUserOpts = {}): Promise<T> {
  return db.tx(async (q) => {
    const claims = JSON.stringify({ sub: userId, role: 'authenticated', is_anonymous: opts.anonymous ?? true });
    await q.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true), set_config('request.jwt.claim.role', 'authenticated', true)`, [userId, claims]);
    if (opts.topic) await q.query(`select set_config('realtime.topic', $1, true)`, [opts.topic]);
    await q.query('set local role authenticated');
    return fn(q);
  });
}

async function denied(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (e) {
    return e as Error;
  }
  throw new Error('Une erreur de permission était attendue.');
}

/** Prépare une partie à 6 joueurs en enquête, avec quelques interactions pour les tests RLS. */
async function setupInvestigation(): Promise<{ game: TestGame; outsider: string }> {
  const game = await setupGame(db, 6, { start: true });
  await enterInvestigation(db, game);
  const outsider = (await newUser(db)).userId;
  return { game, outsider };
}

beforeAll(async () => {
  process.env.NITRO_GM_PROVIDER = 'offline';
  db = await createTestDb();
});

afterAll(async () => {
  setDb(null);
  await db.close();
});

describe('RLS — lecture des parties, événements et secrets', () => {
  it('un membre ne lit que ses parties ; un non-membre ne voit rien', async () => {
    const { game, outsider } = await setupInvestigation();
    const member = game.host.userId;
    const gamesAsMember = await asUser(member, (q) => q.query('select id from public.games where id = $1', [game.gameId]));
    expect(gamesAsMember).toHaveLength(1);
    const statesAsMember = await asUser(member, (q) => q.query('select game_id from public.game_state where game_id = $1', [game.gameId]));
    expect(statesAsMember).toHaveLength(1);
    const playersAsMember = await asUser(member, (q) => q.query('select id from public.game_players where game_id = $1', [game.gameId]));
    expect(playersAsMember).toHaveLength(6);

    for (const table of ['public.games', 'public.game_state', 'public.game_players', 'public.game_results', 'public.player_discoveries']) {
      const rows = await asUser(outsider, (q) => q.query(`select * from ${table} where ${table === 'public.games' ? 'id' : table === 'public.game_state' || table === 'public.game_results' ? 'game_id' : 'game_id'} = $1`, [game.gameId]));
      expect(rows, `${table} ne doit rien renvoyer à un non-membre`).toHaveLength(0);
    }
  });

  it('aucun accès direct aux tables private.* pour authenticated', async () => {
    const { game } = await setupInvestigation();
    for (const table of ['private.player_secrets', 'private.player_roles', 'private.story_versions', 'private.story_clues', 'private.story_characters_private', 'private.ai_interactions_raw']) {
      const err = await denied(asUser(game.host.userId, (q) => q.query(`select * from ${table} limit 1`)));
      expect(err.message).toMatch(/permission denied|refusé/i);
    }
  });

  it('private.get_my_role ne renvoie que le rôle du joueur courant (null pour un non-membre)', async () => {
    const { game, outsider } = await setupInvestigation();
    const expected = await getMyRole(db, { userId: game.others[0].userId, gameId: game.gameId });
    const roleAsPlayer = await asUser(game.others[0].userId, (q) => q.query<{ role: Record<string, unknown> | null }>('select private.get_my_role($1) as role', [game.gameId]));
    const role = roleAsPlayer[0].role!;
    expect(role.character_id).toBe(expected.character.id);
    expect(role.secret).toBe(expected.secret);
    expect(role.game_player_id).toBe(game.others[0].playerId);

    // Un autre joueur obtient SON rôle, pas celui-ci
    const otherRole = (await asUser(game.others[1].userId, (q) => q.query<{ role: Record<string, unknown> }>('select private.get_my_role($1) as role', [game.gameId])))[0].role;
    expect(otherRole.game_player_id).toBe(game.others[1].playerId);
    expect(otherRole.character_id).not.toBe(role.character_id);

    const outsiderRole = await asUser(outsider, (q) => q.query<{ role: unknown }>('select private.get_my_role($1) as role', [game.gameId]));
    expect(outsiderRole[0].role).toBeNull();

    // Aucun secret des autres personnages dans le rôle retourné
    const roleStr = JSON.stringify(role);
    for (const r of await Promise.all(game.all.filter((p) => p.playerId !== game.others[0].playerId).map((p) => getMyRole(db, { userId: p.userId, gameId: game.gameId })))) {
      expect(roleStr).not.toContain(r.secret);
    }
  });

  it('private.get_my_clues ne renvoie que les indices publics et les indices personnels du joueur', async () => {
    const { game, outsider } = await setupInvestigation();
    // Retrouve le porteur de junior (seul personnage avec l'indice personnel c3)
    let junior = game.all[0];
    for (const p of game.all) {
      const r = await getMyRole(db, { userId: p.userId, gameId: game.gameId });
      if (r.character.id === 'junior') junior = p;
    }
    const juniorClues = (await asUser(junior.userId, (q) => q.query<{ clues: { clue_id: string; audience: string }[] }>('select private.get_my_clues($1) as clues', [game.gameId])))[0].clues;
    expect(juniorClues.map((c) => c.clue_id).sort()).toEqual(['c1', 'c2', 'c3']);
    expect(juniorClues.find((c) => c.clue_id === 'c3')?.audience).toBe('personal');

    const other = game.all.find((p) => p.playerId !== junior.playerId)!;
    const otherClues = (await asUser(other.userId, (q) => q.query<{ clues: { clue_id: string; audience: string }[] }>('select private.get_my_clues($1) as clues', [game.gameId])))[0].clues;
    expect(otherClues.map((c) => c.clue_id).sort()).toEqual(['c1', 'c2']);
    expect(JSON.stringify(otherClues)).not.toContain('c3');
    expect(JSON.stringify(otherClues)).not.toContain('lumière verte');

    const outsiderClues = (await asUser(outsider, (q) => q.query<{ clues: unknown[] }>('select private.get_my_clues($1) as clues', [game.gameId])))[0].clues;
    expect(outsiderClues).toEqual([]);

    // La table player_discoveries ne laisse pas voir la découverte personnelle de junior aux autres
    const seenByOther = await asUser(other.userId, (q) => q.query('select clue_id from public.player_discoveries where game_id = $1', [game.gameId]));
    expect(seenByOther.map((r) => (r as { clue_id: string }).clue_id).sort()).toEqual(['c1', 'c2']);
    const seenByJunior = await asUser(junior.userId, (q) => q.query('select clue_id from public.player_discoveries where game_id = $1', [game.gameId]));
    expect(seenByJunior.map((r) => (r as { clue_id: string }).clue_id).sort()).toEqual(['c1', 'c2', 'c3']);
  });

  it('les événements privés (rôle assigné, indice personnel) ne sont visibles que par leur destinataire', async () => {
    const { game } = await setupInvestigation();
    const p1 = game.all[0];
    const p2 = game.all[1];
    const eventsP1 = await asUser(p1.userId, (q) => q.query<{ type: string; visibility: string; target_player_id: string | null }>('select type, visibility, target_player_id from public.game_events where game_id = $1 order by seq', [game.gameId]));
    const privateP1 = eventsP1.filter((e) => e.visibility === 'private');
    // Le joueur 1 voit SON role_assigned + ses éventuels indices personnels, jamais ceux des autres
    expect(privateP1.length).toBeGreaterThanOrEqual(1);
    expect(privateP1.every((e) => e.target_player_id === p1.playerId)).toBe(true);
    expect(eventsP1.some((e) => e.type === 'role_assigned')).toBe(true);

    const eventsP2 = await asUser(p2.userId, (q) => q.query<{ type: string; visibility: string; target_player_id: string | null }>('select type, visibility, target_player_id from public.game_events where game_id = $1 order by seq', [game.gameId]));
    const privateP2 = eventsP2.filter((e) => e.visibility === 'private');
    expect(privateP2.every((e) => e.target_player_id === p2.playerId)).toBe(true);
    // Le total des événements vus par p1 (privés) est strictement inférieur au journal complet
    const total = (await db.query<{ c: number }>('select count(*)::int as c from public.game_events where game_id = $1', [game.gameId]))[0].c;
    expect(eventsP1.length).toBeLessThan(total);
    // Les événements privés ont toujours une charge publique vide
    const leaked = await db.query<{ c: number }>(`select count(*)::int as c from public.game_events where game_id = $1 and visibility = 'private' and public_payload <> '{}'::jsonb`, [game.gameId]);
    expect(leaked[0].c).toBe(0);
  });

  it('les votes ne sont jamais lisibles par les clients, même membres', async () => {
    const game = await setupGame(db, 4, { start: true });
    await enterInvestigation(db, game);
    await openVoting(db, { ...game, revision: 0 });
    const role = await getMyRole(db, { userId: game.host.userId, gameId: game.gameId });
    await castVote(db, { userId: game.host.userId, gameId: game.gameId, accused_character_id: role.character.id === 'dido' ? 'awa' : 'dido', client_action_id: randomUUID() });
    // Aucun droit SELECT n'est accordé sur public.votes : la lecture est refusée au niveau privilèges
    const errRead = await denied(asUser(game.host.userId, (q) => q.query('select * from public.votes where game_id = $1', [game.gameId])));
    expect(errRead.message).toMatch(/permission denied|refusé/i);
    const insert = await denied(asUser(game.host.userId, (q) => q.query(`insert into public.votes (game_id, voter_player_id, accused_character_id) values ($1, $2, 'dido')`, [game.gameId, game.host.playerId])));
    expect(insert).toBeTruthy();
    // Même la fonction private.tally_votes reste muette hors phase de révélation
    const tally = (await asUser(game.host.userId, (q) => q.query<{ t: unknown }>('select private.tally_votes($1) as t', [game.gameId])))[0].t;
    expect(tally).toBeNull();
  });

  it('aucune écriture client sur les tables de jeu (INSERT/UPDATE/DELETE refusés)', async () => {
    const { game } = await setupInvestigation();
    const uid = game.host.userId;
    const attempts: Promise<unknown>[] = [
      asUser(uid, (q) => q.query(`update public.game_state set status = 'completed' where game_id = $1`, [game.gameId])),
      asUser(uid, (q) => q.query(`update public.game_players set is_host = true where game_id = $1`, [game.gameId])),
      asUser(uid, (q) => q.query(`insert into public.game_events (game_id, seq, type, visibility, target_player_id, public_payload, revision) values ($1, 9999, 'fake', 'public', null, '{}'::jsonb, 1)`, [game.gameId])),
      asUser(uid, (q) => q.query(`insert into public.player_discoveries (game_id, game_player_id, clue_id) values ($1, null, 'c9')`, [game.gameId])),
      asUser(uid, (q) => q.query(`delete from public.games where id = $1`, [game.gameId])),
      asUser(uid, (q) => q.query(`insert into public.ai_interactions (id, game_id, question, reply, safety_status, model_id) values ($1, $2, 'q', '{}'::jsonb, 'ok', 'fake')`, [randomUUID(), game.gameId])),
    ];
    const results = await Promise.allSettled(attempts);
    for (const r of results) expect(r.status).toBe('rejected');
    // L'état réel de la partie n'a pas bougé
    const state = (await db.query<{ status: string }>('select status from public.game_state where game_id = $1', [game.gameId]))[0];
    expect(state.status).toBe('in_progress');
  });

  it('private.get_reveal ne révèle la vérité qu’en phase revealing/completed et seulement aux membres', async () => {
    const game = await setupGame(db, 4, { start: true });
    await enterInvestigation(db, game);
    type RevealShape = { truth: { culprit: string }; secrets: unknown[] };
    let reveal: unknown = (await db.query<{ reveal: unknown }>('select private.get_reveal($1) as reveal', [game.gameId]))[0].reveal;
    expect(reveal).toBeNull();

    await openVoting(db, { ...game, revision: 0 });
    for (const p of game.all) {
      const role = await getMyRole(db, { userId: p.userId, gameId: game.gameId });
      await castVote(db, { userId: p.userId, gameId: game.gameId, accused_character_id: role.character.id === 'dido' ? 'awa' : 'dido', client_action_id: randomUUID() });
    }
    const snap = await getGameSnapshot(db, { userId: game.host.userId, gameId: game.gameId });
    expect(snap.state.status).toBe('revealing');

    // Membre : vérité + secrets disponibles via la fonction security definer
    reveal = (await asUser(game.others[0].userId, (q) => q.query<{ reveal: RevealShape }>('select private.get_reveal($1) as reveal', [game.gameId])))[0].reveal!;
    const revealed = reveal as RevealShape;
    expect(revealed.truth.culprit).toBe('dido');
    expect(revealed.secrets.length).toBe(6);

    // Non-membre : rien
    const outsider = (await newUser(db)).userId;
    const outsiderReveal = (await asUser(outsider, (q) => q.query<{ reveal: unknown }>('select private.get_reveal($1) as reveal', [game.gameId])))[0].reveal;
    expect(outsiderReveal).toBeNull();

    // La première révélation reste réservée à l'hôte (le service applique la règle du moteur)
    const notHost = await revealNext(db, { userId: game.others[0].userId, gameId: game.gameId, revision: snap.state.revision }).catch((e) => e);
    expect(notHost).toBeInstanceOf(Error);
  });

  it('les résultats et l’historique IA ne sont lisibles que par les membres / le joueur concerné', async () => {
    const { game, outsider } = await setupInvestigation();
    await askGm(db, { userId: game.host.userId, gameId: game.gameId, question: 'Qui pouvait savoir pour le vent ?' });
    const aiAsHost = await asUser(game.host.userId, (q) => q.query('select id, question from public.ai_interactions where game_id = $1', [game.gameId]));
    expect(aiAsHost).toHaveLength(1);
    const aiAsOther = await asUser(game.others[0].userId, (q) => q.query('select id from public.ai_interactions where game_id = $1', [game.gameId]));
    expect(aiAsOther).toHaveLength(0);
    const aiAsOutsider = await asUser(outsider, (q) => q.query('select id from public.ai_interactions where game_id = $1', [game.gameId]));
    expect(aiAsOutsider).toHaveLength(0);
    // ai_interactions_raw est dans private : inaccessible
    const rawErr = await denied(asUser(game.host.userId, (q) => q.query('select * from private.ai_interactions_raw limit 1')));
    expect(rawErr).toBeTruthy();
  });
});

describe('RLS — profils, enquêtes et administration', () => {
  it('les enquêtes actives sont lisibles par authenticated ; un invité anonyme ne peut pas écrire', async () => {
    const { game } = await setupInvestigation();
    const stories = await asUser(game.host.userId, (q) => q.query('select slug, title from public.stories'));
    expect(stories.length).toBeGreaterThanOrEqual(1);
    const chars = await asUser(game.host.userId, (q) => q.query('select character_id from public.story_characters_public limit 20'));
    expect(chars.length).toBeGreaterThanOrEqual(4);
    // Aucun contenu privé dans les tables publiques dérivées
    const publicChars = await asUser(game.host.userId, (q) => q.query('select * from public.story_characters_public'));
    expect(JSON.stringify(publicChars)).not.toContain('endetté');

    // Un invité n'est pas admin : sa mise à jour ne touche aucune ligne (RLS) et le titre reste intact
    await asUser(game.host.userId, (q) => q.query(`update public.stories set title = 'piraté'`));
    const before = (await db.query<{ title: string }>('select title from public.stories where is_active = true')).map((r) => r.title);
    expect(before).not.toContain('piraté');
    const err2 = await denied(asUser(game.host.userId, (q) => q.query(`insert into public.profiles (id, display_name, role) values ($1, 'x', 'admin')`, [game.host.userId])));
    expect(err2).toBeTruthy();
    // Auto-promotion via UPDATE : aucune ligne modifiée (seule display_name est modifiable, et sa propre ligne seulement)
    await asUser(game.host.userId, (q) => q.query(`update public.profiles set display_name = 'Moi' where id = $1`, [game.host.userId]));
    const profile = (await db.query<{ display_name: string | null; role: string }>('select display_name, role from public.profiles where id = $1', [game.host.userId]))[0];
    expect(profile?.role).not.toBe('admin');
  });

  it('un administrateur non anonyme peut gérer les enquêtes ; un compte anonyme ne le peut jamais', async () => {
    const admin = await newUser(db);
    await db.query(`insert into public.profiles (id, display_name, role) values ($1, 'Admin', 'admin') on conflict (id) do update set role = 'admin'`, [admin.userId]);
    const slug = `test-admin-${Date.now()}`;
    // Admin non anonyme : insertion autorisée
    await asUser(
      admin.userId,
      async (q) => {
        await q.query(`insert into public.stories (slug, title, summary, location, duration_min, min_players, max_players, difficulty, access, is_active) values ($1, 'T', 'S', 'L', 30, 4, 6, 1, 'free', false)`, [slug]);
      },
      { anonymous: false },
    );
    const row = (await db.query<{ id: string }>('select id from public.stories where slug = $1', [slug]))[0];
    expect(row.id).toBeTruthy();
    // Nettoyage (superutilisateur)
    await db.query('delete from public.stories where id = $1', [row.id]);

    // Même profil admin mais jeton anonyme : bloqué par la politique restrictive "no anonymous admin"
    const err = await denied(
      asUser(
        admin.userId,
        (q) => q.query(`insert into public.stories (slug, title, summary, location, duration_min, min_players, max_players, difficulty, access, is_active) values ($1, 'T', 'S', 'L', 30, 4, 6, 1, 'free', false)`, [`${slug}-anon`]),
        { anonymous: true },
      ),
    );
    expect(err).toBeTruthy();
    expect((await db.query('select 1 from public.stories where slug = $1', [`${slug}-anon`])).length).toBe(0);
  });

  it('un joueur ne lit que son propre profil', async () => {
    const a = await newUser(db);
    const b = await newUser(db);
    await db.query(`insert into public.profiles (id, display_name) values ($1, 'A'), ($2, 'B') on conflict (id) do nothing`, [a.userId, b.userId]);
    const rows = await asUser(a.userId, (q) => q.query('select id from public.profiles'));
    expect(rows).toEqual([{ id: a.userId }]);
  });
});

describe('Realtime — politiques des canaux et trigger de diffusion', () => {
  it('le trigger insère les messages du canal game:<id> et player:<id> sans secret, et la RLS filtre par topic', async () => {
    const { game, outsider } = await setupInvestigation();
    // Le journal realtime.messages contient des messages pour cette partie (trigger after insert)
    const all = await db.query<{ topic: string; event: string; payload: { type?: string; payload?: Record<string, unknown> } }>('select topic, event, payload from realtime.messages where topic = $1 order by id', [`game:${game.gameId}`]);
    expect(all.length).toBeGreaterThan(0);
    // Les messages publics ne contiennent jamais de secret
    const secretSnippets = ['endetté', 'lampe frontale', 'housse', 'emprunté', 'pardon', 'plage', 'lumière verte', 'coin du DJ', 'cagnotte disparue'];
    for (const m of all) {
      expect(m.payload.type).not.toBe('role_assigned');
      const s = JSON.stringify(m.payload);
      for (const snippet of secretSnippets) expect(s, `message public ${m.payload.type} ne doit pas contenir « ${snippet} »`).not.toContain(snippet);
      // Jamais d'événement d'indice personnel (c3/c4/c5) dans le canal public
      expect(s).not.toMatch(/"clue_id":\s*"c[345]"/);
      expect(s).not.toMatch(/"clue_id": "c[345]"/);
    }
    const privateMsgs = await db.query<{ topic: string; payload: { type: string; seq?: number } }>('select topic, payload from realtime.messages where topic like $1 order by id', [`player:${game.host.playerId}`]);
    expect(privateMsgs.length).toBeGreaterThan(0);
    expect(privateMsgs.every((m) => m.payload.type === 'private_update' && Object.keys(m.payload).length === 2)).toBe(true);

    // RLS : un membre lit le canal game:<id> de sa partie…
    const asMember = await asUser(game.host.userId, (q) => q.query('select id from realtime.messages where topic = $1', [`game:${game.gameId}`]), { topic: `game:${game.gameId}` });
    expect(asMember.length).toBeGreaterThan(0);
    // …mais pas le canal player:<id> d'un autre joueur
    const otherPlayerChannel = await asUser(game.host.userId, (q) => q.query('select id from realtime.messages where topic = $1', [`player:${game.others[0].playerId}`]), { topic: `player:${game.others[0].playerId}` });
    expect(otherPlayerChannel).toHaveLength(0);
    // …et lit son propre canal player:<id>
    const ownChannel = await asUser(game.host.userId, (q) => q.query('select id from realtime.messages where topic = $1', [`player:${game.host.playerId}`]), { topic: `player:${game.host.playerId}` });
    expect(ownChannel.length).toBeGreaterThan(0);
    // Un non-membre ne lit pas le canal public de la partie
    const asOutsider = await asUser(outsider, (q) => q.query('select id from realtime.messages where topic = $1', [`game:${game.gameId}`]), { topic: `game:${game.gameId}` });
    expect(asOutsider).toHaveLength(0);
  });

  it('un client ne peut pas diffuser lui-même sur un canal broadcast (seule la présence est autorisée)', async () => {
    const { game } = await setupInvestigation();
    const err = await denied(
      asUser(game.host.userId, (q) => q.query(`insert into realtime.messages (topic, extension, event, payload, private) values ($1, 'broadcast', 'hack', '{}'::jsonb, true)`, [`game:${game.gameId}`]), {
        topic: `game:${game.gameId}`,
      }),
    );
    expect(err).toBeTruthy();

    // La présence sur le canal de sa partie est autorisée (allocation de sièges)
    await asUser(
      game.host.userId,
      async (q) => {
        await q.query(`insert into realtime.messages (topic, extension, event, payload, private) values ($1, 'presence', 'track', '{}'::jsonb, true)`, [`game:${game.gameId}`]);
      },
      { topic: `game:${game.gameId}` },
    );
    const presences = await db.query<{ extension: string }>(`select extension from realtime.messages where topic = $1 and extension = 'presence'`, [`game:${game.gameId}`]);
    expect(presences.length).toBe(1);
  });
});

void ({} as Queryable | undefined);

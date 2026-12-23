import { createDb, setDb, type Db } from '../../server/lib/db';
import { initDatabase } from '../../server/lib/migrate';
import { createGuestSession } from '../../server/lib/auth';
import { createGame, joinGame, getGameSnapshot, applyAction, startGame } from '../../server/services/games';

/** Base PGlite en mémoire, migrée et seedée, installée comme base courante. */
export async function createTestDb(): Promise<Db> {
  const db = await createDb('memory://');
  await initDatabase(db);
  setDb(db);
  return db;
}

export interface TestUser {
  userId: string;
  token: string;
}

export async function newUser(db: Db): Promise<TestUser> {
  const session = await createGuestSession(db);
  return { userId: session.user_id, token: session.token };
}

export interface TestGame {
  gameId: string;
  code: string;
  host: TestUser & { playerId: string; pseudo: string; rejoinCode: string };
  others: (TestUser & { playerId: string; pseudo: string; rejoinCode: string })[];
  all: (TestUser & { playerId: string; pseudo: string; rejoinCode: string })[];
  revision: number;
}

/** Crée une partie à n joueurs (hôte + n-1 invités), renvoie l'état prêt pour un lancement. */
export async function setupGame(db: Db, n: number, opts: { start?: boolean } = {}): Promise<TestGame> {
  const hostUser = await newUser(db);
  const created = await createGame(db, { userId: hostUser.userId, storySlug: 'la-nuit-des-torches', pseudo: 'Hôte' });
  const host = { ...hostUser, playerId: created.me.game_player_id, pseudo: created.me.pseudo, rejoinCode: created.me.rejoin_code };
  const others: TestGame['others'] = [];
  for (let i = 2; i <= n; i++) {
    const u = await newUser(db);
    const pseudo = `Joueur${i}`;
    const joined = await joinGame(db, { userId: u.userId, code: created.code, pseudo });
    others.push({ ...u, playerId: joined.me.game_player_id, pseudo, rejoinCode: joined.me.rejoin_code });
  }
  const all = [host, ...others];
  let revision = 0;
  if (opts.start) {
    const snap = await getGameSnapshot(db, { userId: host.userId, gameId: created.game_id });
    const started = await startGame(db, { userId: host.userId, gameId: created.game_id, revision: snap.state.revision });
    revision = started.state.revision;
  }
  return { gameId: created.game_id, code: created.code, host, others, all, revision };
}

/** Fait lire leur rôle à tous les joueurs pour entrer dans l'étape d'enquête. */
export async function enterInvestigation(db: Db, game: TestGame): Promise<number> {
  let revision = game.revision;
  for (const p of game.all) {
    const snap = await getGameSnapshot(db, { userId: p.userId, gameId: game.gameId });
    const res = await applyAction(db, { userId: p.userId, gameId: game.gameId, action: { type: 'mark_role_read', payload: {}, revision: snap.state.revision } });
    revision = res.state.revision;
  }
  return revision;
}

/** Ouvre le conseil (vote) ; renvoie la révision courante. */
export async function openVoting(db: Db, game: TestGame & { revision: number }): Promise<number> {
  const snap = await getGameSnapshot(db, { userId: game.host.userId, gameId: game.gameId });
  const res = await applyAction(db, { userId: game.host.userId, gameId: game.gameId, action: { type: 'open_vote', payload: {}, revision: snap.state.revision } });
  return res.state.revision;
}

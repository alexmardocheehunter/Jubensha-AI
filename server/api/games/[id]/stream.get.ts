import { defineHandler } from 'nitro';
import { conflict, forbidden, route } from '../../../lib/http';
import { appDb, authUserId, uuidParam } from '../../../lib/route-helpers';
import { getMembership, maybeLazyAdvance } from '../../../services/games';
import { realtime } from '../../../lib/realtime';

/**
 * Flux temps réel local (SSE). Équivalent en processus des canaux Broadcast privés
 * `game:<game_id>` et `player:<game_player_id>` : la charge utile publique ne contient
 * jamais de secret, un événement privé n'envoie qu'un signal `private_update`.
 */
export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    if (db.kind === 'postgres') {
      // Plusieurs instances du serveur : seuls les canaux Supabase reçoivent tous les événements.
      throw conflict('use_supabase_realtime', 'Abonne-toi aux canaux Supabase Realtime game:<id> et player:<id>.');
    }
    const userId = await authUserId(event);
    const gameId = uuidParam(event, 'id');
    await maybeLazyAdvance(db, gameId);
    const membership = await getMembership(db, gameId, userId);
    if (!membership) throw forbidden('Tu n’es pas membre de cette partie.', 'not_member');

    const encoder = new TextEncoder();
    let cleanup: (() => void) | null = null;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        const write = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            closed = true;
          }
        };
        const send = (msg: { event: string; data: string }) => write(`event: ${msg.event}\ndata: ${msg.data}\n\n`);
        write(`retry: 3000\n\n`);
        send({ event: 'hello', data: JSON.stringify({ ok: true, game_player_id: membership.game_player_id, server_time: new Date().toISOString() }) });
        const unsubGame = realtime.subscribeGame(gameId, send);
        const unsubPlayer = realtime.subscribePlayer(membership.game_player_id, send);
        const heartbeat = setInterval(() => write(`: ping ${Date.now()}\n\n`), 15_000);
        cleanup = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          unsubGame();
          unsubPlayer();
          try {
            controller.close();
          } catch {
            // déjà fermé
          }
        };
        const onAbort = () => cleanup?.();
        event.req.signal?.addEventListener?.('abort', onAbort);
      },
      cancel() {
        cleanup?.();
      },
    });
    return new Response(stream, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      },
    });
  }),
);

/**
 * Temps réel local (runtime sans Supabase) : équivalent en processus du trigger
 * `private.broadcast_game_event()` + Realtime Broadcast privé.
 * Les événements ne sont publiés qu'APRÈS le commit de la transaction.
 * En production Supabase, le trigger SQL diffuse les mêmes charges utiles nettoyées.
 */

export interface RealtimeEvent {
  seq: number;
  type: string;
  revision: number;
  payload: Record<string, unknown>;
  visibility: 'public' | 'private';
  targetPlayerId?: string | null;
}

export interface SseMessage {
  event: string;
  data: string;
}

type Listener = (msg: SseMessage) => void;

class RealtimeHub {
  private games = new Map<string, Set<Listener>>();
  private players = new Map<string, Set<Listener>>();

  subscribeGame(gameId: string, fn: Listener): () => void {
    let set = this.games.get(gameId);
    if (!set) this.games.set(gameId, (set = new Set()));
    set.add(fn);
    return () => {
      set!.delete(fn);
      if (set!.size === 0) this.games.delete(gameId);
    };
  }

  subscribePlayer(playerId: string, fn: Listener): () => void {
    let set = this.players.get(playerId);
    if (!set) this.players.set(playerId, (set = new Set()));
    set.add(fn);
    return () => {
      set!.delete(fn);
      if (set!.size === 0) this.players.delete(playerId);
    };
  }

  /** Diffuse des événements déjà commités. Public → canal game:<id> ; privé → player:<id> (signal seul). */
  publish(gameId: string, events: RealtimeEvent[]): void {
    for (const ev of events) {
      if (ev.visibility === 'public') {
        const msg: SseMessage = {
          event: 'message',
          data: JSON.stringify({ seq: Number(ev.seq), type: ev.type, revision: Number(ev.revision), payload: ev.payload }),
        };
        for (const fn of this.games.get(gameId) ?? []) safeCall(fn, msg);
      } else if (ev.targetPlayerId) {
        const msg: SseMessage = {
          event: 'message',
          data: JSON.stringify({ seq: Number(ev.seq), type: 'private_update', revision: Number(ev.revision), payload: {} }),
        };
        for (const fn of this.players.get(ev.targetPlayerId) ?? []) safeCall(fn, msg);
      }
    }
  }

  subscriberCount(gameId: string): number {
    return this.games.get(gameId)?.size ?? 0;
  }
}

function safeCall(fn: Listener, msg: SseMessage): void {
  try {
    fn(msg);
  } catch {
    // un abonné mort ne doit jamais casser une écriture de jeu
  }
}

export const realtime = new RealtimeHub();

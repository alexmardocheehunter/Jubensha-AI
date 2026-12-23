import { defineHandler } from 'nitro';
import { route } from '../../../lib/http';
import { appDb, authUserId, searchParam, uuidParam } from '../../../lib/route-helpers';
import { getStateSince } from '../../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    const sinceRaw = Number(searchParam(event, 'since') ?? '0');
    const since = Number.isFinite(sinceRaw) && sinceRaw > 0 ? Math.floor(sinceRaw) : 0;
    return getStateSince(db, { userId, gameId: uuidParam(event, 'id'), since });
  }),
);

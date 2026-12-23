import { defineHandler } from 'nitro';
import { route } from '../../../lib/http';
import { appDb, authUserId, uuidParam } from '../../../lib/route-helpers';
import { getResults } from '../../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    return getResults(db, { userId, gameId: uuidParam(event, 'id') });
  }),
);

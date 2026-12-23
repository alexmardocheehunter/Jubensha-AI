import { defineHandler } from 'nitro';
import { route } from '../../../lib/http';
import { appDb, authUserId, uuidParam } from '../../../lib/route-helpers';
import { getMyRole } from '../../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    return getMyRole(db, { userId, gameId: uuidParam(event, 'id') });
  }),
);

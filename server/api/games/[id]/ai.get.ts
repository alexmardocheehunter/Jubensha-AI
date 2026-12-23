import { defineHandler } from 'nitro';
import { route } from '../../../lib/http';
import { appDb, authUserId, uuidParam } from '../../../lib/route-helpers';
import { getAiHistory } from '../../../lib/gm/ask';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    return getAiHistory(db, { userId, gameId: uuidParam(event, 'id') });
  }),
);

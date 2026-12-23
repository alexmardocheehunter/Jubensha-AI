import { defineHandler } from 'nitro';
import { StartGameBody } from '@jubensha/shared';
import { route } from '../../lib/http';
import { appDb, authUserId, readBody } from '../../lib/route-helpers';
import { startGame } from '../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    const body = await readBody(event, StartGameBody);
    return startGame(db, { userId, gameId: body.game_id, revision: body.revision });
  }),
);

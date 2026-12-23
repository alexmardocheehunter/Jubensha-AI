import { defineHandler } from 'nitro';
import { RejoinBody } from '@jubensha/shared';
import { route } from '../../../lib/http';
import { appDb, authUserId, readBody, uuidParam } from '../../../lib/route-helpers';
import { rejoinGame } from '../../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    const body = await readBody(event, RejoinBody);
    return rejoinGame(db, {
      gameId: uuidParam(event, 'id'),
      userId,
      pseudo: body.pseudo,
      rejoinCode: body.rejoin_code,
    });
  }),
);

import { defineHandler } from 'nitro';
import { RevealBody } from '@jubensha/shared';
import { route } from '../../../lib/http';
import { appDb, authUserId, readBody, uuidParam } from '../../../lib/route-helpers';
import { revealNext } from '../../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    const body = await readBody(event, RevealBody);
    return revealNext(db, {
      userId,
      gameId: uuidParam(event, 'id'),
      revision: body.revision,
      client_action_id: body.client_action_id,
    });
  }),
);

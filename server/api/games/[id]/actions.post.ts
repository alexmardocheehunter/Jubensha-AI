import { defineHandler } from 'nitro';
import { ActionBody } from '@jubensha/shared';
import { route } from '../../../lib/http';
import { appDb, authUserId, readBody, uuidParam } from '../../../lib/route-helpers';
import { applyAction } from '../../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    const body = await readBody(event, ActionBody);
    return applyAction(db, {
      userId,
      gameId: uuidParam(event, 'id'),
      action: { type: body.type, payload: body.payload, revision: body.revision, client_action_id: body.client_action_id },
    });
  }),
);

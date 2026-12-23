import { defineHandler } from 'nitro';
import { VoteBody } from '@jubensha/shared';
import { route } from '../../../lib/http';
import { appDb, authUserId, readBody, uuidParam } from '../../../lib/route-helpers';
import { castVote } from '../../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    const body = await readBody(event, VoteBody);
    return castVote(db, {
      userId,
      gameId: uuidParam(event, 'id'),
      accused_character_id: body.accused_character_id,
      round: body.round,
      client_action_id: body.client_action_id,
    });
  }),
);

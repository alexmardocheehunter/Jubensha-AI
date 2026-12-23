import { defineHandler } from 'nitro';
import { AskGmBody } from '@jubensha/shared';
import { route } from '../../../lib/http';
import { appDb, authUserId, readBody, uuidParam } from '../../../lib/route-helpers';
import { askGm } from '../../../lib/gm/ask';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    const body = await readBody(event, AskGmBody);
    return askGm(db, { userId, gameId: uuidParam(event, 'id'), question: body.question });
  }),
);

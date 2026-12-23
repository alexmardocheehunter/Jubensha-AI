import { defineHandler } from 'nitro';
import { JoinGameBody } from '@jubensha/shared';
import { route } from '../../lib/http';
import { appDb, authUserId, readBody } from '../../lib/route-helpers';
import { joinGame } from '../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    const body = await readBody(event, JoinGameBody);
    return joinGame(db, { userId, code: body.code, pseudo: body.pseudo });
  }),
);

import { defineHandler } from 'nitro';
import { CreateGameBody } from '@jubensha/shared';
import { route } from '../../lib/http';
import { appDb, authUserId, readBody } from '../../lib/route-helpers';
import { createGame } from '../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const userId = await authUserId(event);
    const body = await readBody(event, CreateGameBody);
    return createGame(db, { userId, storySlug: body.story_slug, pseudo: body.pseudo });
  }),
);

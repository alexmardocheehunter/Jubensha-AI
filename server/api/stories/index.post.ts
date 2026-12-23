import { defineHandler } from 'nitro';
import { PublishStoryBody } from '@jubensha/shared';
import { route } from '../../lib/http';
import { appDb, readBody } from '../../lib/route-helpers';
import { requireAdmin } from '../../lib/auth';
import { adminCreateStory } from '../../services/stories';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    await requireAdmin(db, event.req);
    const body = await readBody(event, PublishStoryBody);
    return adminCreateStory(db, body.content);
  }),
);

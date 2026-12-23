import { defineHandler } from 'nitro';
import { route } from '../../lib/http';
import { appDb } from '../../lib/route-helpers';
import { listStories } from '../../services/stories';

export default defineHandler(
  route(async () => {
    const db = await appDb();
    return listStories(db);
  }),
);

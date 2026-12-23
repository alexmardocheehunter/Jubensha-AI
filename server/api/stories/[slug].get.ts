import { defineHandler } from 'nitro';
import { route } from '../../lib/http';
import { appDb, param } from '../../lib/route-helpers';
import { getStoryBySlug } from '../../services/stories';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    return getStoryBySlug(db, param(event, 'slug'));
  }),
);

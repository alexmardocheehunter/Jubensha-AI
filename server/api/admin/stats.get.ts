import { defineHandler } from 'nitro';
import { route } from '../../lib/http';
import { appDb } from '../../lib/route-helpers';
import { requireAdmin } from '../../lib/auth';
import { adminStats } from '../../services/stories';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    await requireAdmin(db, event.req);
    return adminStats(db);
  }),
);

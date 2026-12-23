import { defineHandler } from 'nitro';
import { route } from '../lib/http';
import { appDb } from '../lib/route-helpers';
import { gmProviderInfo } from '../lib/gm/ask';

export default defineHandler(
  route(async () => {
    const db = await appDb();
    const row = (await db.query<{ ok: number }>('select 1 as ok'))[0];
    return { ok: true, db: row?.ok === 1, gm: gmProviderInfo(), time: new Date().toISOString() };
  }),
);

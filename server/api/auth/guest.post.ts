import { defineHandler } from 'nitro';
import { route } from '../../lib/http';
import { appDb } from '../../lib/route-helpers';
import { createGuestSession } from '../../lib/auth';

/** Session invité locale (équivalent de supabase.auth.signInAnonymously côté Supabase). */
export default defineHandler(
  route(async () => {
    const db = await appDb();
    const session = await createGuestSession(db);
    return { token: session.token, user_id: session.user_id, expires_at: session.expires_at, is_anonymous: true };
  }),
);

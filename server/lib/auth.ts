import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Db } from './db';
import { serverEnv } from './env';
import { ApiException, bearerToken, conflict, forbidden, unauthorized } from './http';

interface SessionPayload {
  sub: string;
  role: 'authenticated';
  is_anonymous: boolean;
  iat: number;
  exp: number;
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64url');

function sign(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

/** Jeton de session invité local, au format JWT HS256 (équivalent local de la session anonyme Supabase). */
export function signSession(userId: string, opts: { secret?: string; ttlSec?: number; now?: Date } = {}): string {
  const secret = opts.secret ?? serverEnv.sessionSecret;
  const nowSec = Math.floor((opts.now?.getTime() ?? Date.now()) / 1000);
  const payload: SessionPayload = {
    sub: userId,
    role: 'authenticated',
    is_anonymous: true,
    iat: nowSec,
    exp: nowSec + (opts.ttlSec ?? 30 * 24 * 3600),
  };
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  return `${head}.${body}.${sign(`${head}.${body}`, secret)}`;
}

export function verifySession(token: string, opts: { secret?: string; now?: Date } = {}): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [head, body, sig] = parts;
  const secret = opts.secret ?? serverEnv.sessionSecret;
  const expected = sign(`${head}.${body}`, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload || typeof payload.sub !== 'string') return null;
    const nowSec = Math.floor((opts.now?.getTime() ?? Date.now()) / 1000);
    if (typeof payload.exp === 'number' && payload.exp < nowSec) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Crée un utilisateur invité (auth.users, is_anonymous = true) et renvoie son jeton. */
export async function createGuestSession(db: Db): Promise<{ user_id: string; token: string; expires_at: string }> {
  if (serverEnv.databaseUrl) {
    // Supabase limite lui-même les connexions anonymes par adresse IP : le navigateur doit l'appeler directement.
    throw conflict('use_supabase_auth', 'Ouvre la session invité avec supabase.auth.signInAnonymously().');
  }
  const id = randomUUID();
  await db.query('insert into auth.users (id, is_anonymous) values ($1, true)', [id]);
  const token = signSession(id);
  const payload = verifySession(token);
  return { user_id: id, token, expires_at: new Date((payload?.exp ?? 0) * 1000).toISOString() };
}

let supabase: SupabaseClient | null = null;

function supabaseAuth(): SupabaseClient {
  const { supabaseUrl, supabasePublishableKey } = serverEnv;
  if (!supabaseUrl || !supabasePublishableKey) {
    throw new Error('VITE_SUPABASE_URL et VITE_SUPABASE_PUBLISHABLE_KEY sont obligatoires avec DATABASE_URL.');
  }
  return (supabase ??= createClient(supabaseUrl, supabasePublishableKey, { auth: { persistSession: false, autoRefreshToken: false } }));
}

/** Vérifie la signature et l'expiration d'un jeton Supabase (clés publiques du projet, gardées en mémoire). */
async function supabaseUserId(token: string): Promise<string | null> {
  const { data, error } = await supabaseAuth().auth.getClaims(token);
  if (error && (error.name === 'AuthRetryableFetchError' || (error.status ?? 0) >= 500)) {
    throw new ApiException(503, 'auth_unavailable', 'Le service de connexion ne répond pas. Réessaie dans un instant.');
  }
  return !error && data?.claims.role === 'authenticated' ? data.claims.sub : null;
}

/** Extrait l'utilisateur du jeton Bearer, ou null. */
export async function getAuthUserId(req: Request): Promise<string | null> {
  const token = bearerToken(req);
  if (!token) return null;
  if (serverEnv.databaseUrl) return supabaseUserId(token);
  const payload = verifySession(token);
  return payload?.sub ?? null;
}

/** Exige un jeton valide (et un utilisateur existing dans auth.users). */
export async function requireUserId(db: Db, req: Request): Promise<string> {
  const userId = await getAuthUserId(req);
  if (!userId) throw unauthorized('Session invité requise (en-tête Authorization: Bearer).', 'unauthorized');
  const exists = await db.query('select 1 from auth.users where id = $1', [userId]);
  if (exists.length === 0) throw unauthorized('Session expirée ou inconnue.', 'unauthorized');
  return userId;
}

/** Exige un administrateur (profil admin, jamais un compte anonyme — section 14.2). */
export async function requireAdmin(db: Db, req: Request): Promise<string> {
  const userId = await requireUserId(db, req);
  const rows = await db.query<{ role: string; is_anonymous: boolean }>(
    'select p.role, u.is_anonymous from public.profiles p join auth.users u on u.id = p.id where p.id = $1',
    [userId],
  );
  if (!rows[0] || rows[0].role !== 'admin' || rows[0].is_anonymous) {
    throw forbidden('Réservé aux administrateurs.');
  }
  return userId;
}

import { generateKeyPairSync, sign, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGuestSession, getAuthUserId } from '../server/lib/auth';
import { createDb } from '../server/lib/db';
import { modelPrice, serverEnv } from '../server/lib/env';
import { askGm } from '../server/lib/gm/ask';
import { applyMigrations } from '../server/lib/migrate';
import { createTestDb, enterInvestigation, setupGame } from './helpers/app';

let server: Server | undefined;

/** Serveur HTTP local qui remplace Supabase ou Claude ; renvoie son adresse. */
async function fakeServer(reply: (path: string, body: any) => unknown): Promise<string> {
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(reply(req.url ?? '', raw ? JSON.parse(raw) : null)));
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(() => {
  vi.unstubAllEnvs();
  server?.close();
  server = undefined;
});

describe('sessions Supabase', () => {
  it('accepte un jeton signé par le projet et refuse signature fausse, expiration et rôle anon', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'ES256', use: 'sig', key_ops: ['verify'] };
    vi.stubEnv('VITE_SUPABASE_URL', await fakeServer(() => ({ keys: [jwk] })));
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('DATABASE_URL', 'postgres://exemple.invalid/db');

    const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const token = (claims: object, key = privateKey) => {
      const data = `${b64({ alg: 'ES256', typ: 'JWT', kid: 'k1' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 600, role: 'authenticated', ...claims })}`;
      return `${data}.${sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    };
    const user = (t: string) => getAuthUserId(new Request('http://x', { headers: { authorization: `Bearer ${t}` } }));
    const id = randomUUID();

    expect(await user(token({ sub: id }))).toBe(id);
    expect(await user(token({ sub: id }, generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey))).toBeNull();
    expect(await user(token({ sub: id, exp: 1000 }))).toBeNull();
    expect(await user(token({ sub: id, role: 'anon' }))).toBeNull();
    expect(await user('n.importe.quoi')).toBeNull();
    await expect(createGuestSession(null as never)).rejects.toMatchObject({ code: 'use_supabase_auth' });
  });

  it('refuse le secret de développement en production', () => {
    vi.stubEnv('NITRO_SESSION_SECRET', '');
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => serverEnv.sessionSecret).toThrow(/NITRO_SESSION_SECRET/);
  });
});

describe('droits par défaut de Supabase', () => {
  it('ne laissent pas un utilisateur changer son rôle ni écrire dans une partie', async () => {
    const db = await createDb('memory://');
    await db.exec(readFileSync('supabase/bootstrap-local.sql', 'utf8'));
    await db.exec('alter default privileges in schema public grant all on tables to anon, authenticated');
    await applyMigrations(db);
    const can = async (sql: string) => (await db.query<{ ok: boolean }>(`select ${sql} as ok`))[0].ok;
    expect(await can(`has_column_privilege('authenticated', 'public.profiles', 'role', 'update')`)).toBe(false);
    expect(await can(`has_column_privilege('authenticated', 'public.profiles', 'display_name', 'update')`)).toBe(true);
    expect(await can(`has_table_privilege('authenticated', 'public.votes', 'select')`)).toBe(false);
    expect(await can(`has_table_privilege('anon', 'public.games', 'select')`)).toBe(false);
    await db.close();
  });
});

describe('Le Sage avec Claude (faux serveur local)', () => {
  it('envoie une requête acceptée par les modèles récents, puis enregistre jetons et coût', async () => {
    let sent: any;
    const reply = { message: 'Regarde bien les indices déjà trouvés.', message_type: 'answer', visible_to: 'asker', referenced_clues: [], allowed_actions: ['none'], safety_status: 'ok' };
    const url = await fakeServer((_path, body) => {
      sent = body;
      return {
        id: 'msg_1', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(reply) }],
        usage: { input_tokens: 1000, output_tokens: 200 },
      };
    });
    vi.stubEnv('ANTHROPIC_BASE_URL', `${url}/v1`);
    vi.stubEnv('ANTHROPIC_API_KEY', 'cle-de-test');
    vi.stubEnv('NITRO_GM_PROVIDER', 'anthropic');
    vi.stubEnv('NITRO_GM_MODEL', '');

    const db = await createTestDb();
    const game = await setupGame(db, 4, { start: true });
    await enterInvestigation(db, game);
    const out = await askGm(db, { userId: game.host.userId, gameId: game.gameId, question: 'Que sait-on pour le moment ?' });

    expect(out).toMatchObject({ mode: 'llm', model_id: 'claude-haiku-4-5-20251001' });
    expect(sent).not.toHaveProperty('temperature');
    expect(sent.tool_choice).toBeUndefined();
    const row = (await db.query<{ cost_estimate: string }>('select cost_estimate from public.ai_interactions'))[0];
    expect(Number(row.cost_estimate)).toBe(0.002);
    expect(await db.query('select 1 from private.ai_locks')).toHaveLength(0);
    await db.close();
  });

  it('connaît le tarif des modèles Claude, directs ou par AI Gateway', () => {
    expect(modelPrice('claude-opus-5-6')).toEqual({ input: 4, output: 20 });
    expect(modelPrice('anthropic/claude-haiku-4.5')).toEqual({ input: 1, output: 5 });
  });
});

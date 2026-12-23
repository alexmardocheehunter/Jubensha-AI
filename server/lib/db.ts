import type { PGlite } from '@electric-sql/pglite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { env, serverEnv } from './env';

export type SqlParam = unknown;

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
}

export interface Db extends Queryable {
  exec(sql: string): Promise<void>;
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  /** « postgres » : base distante (Supabase) ; « pglite » : base locale intégrée. */
  kind: 'postgres' | 'pglite';
}

function wrapPglite(pglite: PGlite): Db {
  let chain: Promise<unknown> = Promise.resolve();

  const runQuery = async <T>(q: { query: (sql: string, params?: unknown[]) => Promise<{ rows: T[] }> }, sql: string, params: SqlParam[] = []): Promise<T[]> => {
    const res = await q.query(sql, params);
    return res.rows;
  };

  const db: Db = {
    kind: 'pglite',
    async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
      return runQuery<T>(pglite as never, sql, params);
    },
    async exec(sql: string): Promise<void> {
      await pglite.exec(sql);
    },
    async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
      // PGlite n'a qu'une connexion : on sérialise les transactions pour éviter
      // que deux BEGIN/COMMIT s'entrelacent.
      const previous = chain;
      let release!: () => void;
      chain = new Promise<void>((r) => (release = r));
      await previous.catch(() => undefined);
      try {
        return await pglite.transaction(async (tx) => {
          const q: Queryable = {
            query: <R = Record<string, unknown>>(sql: string, params: SqlParam[] = []) => runQuery<R>(tx as never, sql, params),
          };
          return fn(q);
        });
      } finally {
        release();
      }
    },
    async close(): Promise<void> {
      await pglite.close();
    },
  };
  return db;
}

export async function createDb(dataDir: string): Promise<Db> {
  // Chargé à la demande : inutile en ligne, où la base est distante.
  const { PGlite } = await import('@electric-sql/pglite');
  let pglite: PGlite;
  if (dataDir === 'memory://') {
    pglite = new PGlite();
  } else {
    const abs = resolve(process.cwd(), dataDir);
    mkdirSync(abs, { recursive: true });
    pglite = new PGlite(abs);
  }
  await pglite.waitReady;
  return wrapPglite(pglite);
}

const POOL_SIZE = 5;
const INT8_OID = 20;

function sslOptions(connectionString: string) {
  const host = new URL(connectionString).hostname;
  if (['localhost', '127.0.0.1', '[::1]'].includes(host)) return undefined;
  // Avec le certificat racine de Supabase (DATABASE_CA_CERT), l'identité du serveur est vérifiée ; sinon la liaison est seulement chiffrée.
  const ca = env('DATABASE_CA_CERT');
  return ca ? { ca } : { rejectUnauthorized: false };
}

/** Base Postgres distante (Supabase). Compatible avec le « transaction pooler » : aucune requête préparée nommée. */
export async function createPostgresDb(connectionString: string): Promise<Db> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    connectionString,
    ssl: sslOptions(connectionString),
    max: POOL_SIZE,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    types: {
      // Les bigint (séquences, révisions) tiennent dans un nombre JavaScript, comme avec PGlite.
      getTypeParser: (oid: number, format?: any) => (oid === INT8_OID ? Number : pg.types.getTypeParser(oid, format)),
    } as any,
  });
  if (process.env.VERCEL) {
    const { attachDatabasePool } = await import('@vercel/functions');
    attachDatabasePool(pool);
  }
  // Une connexion inactive coupée par le pooler ne doit pas arrêter le serveur.
  pool.on('error', (e) => console.error('[db] connexion inactive perdue :', e.message));

  return {
    kind: 'postgres',
    async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
      return (await pool.query(sql, params)).rows as T[];
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      let broken: Error | undefined;
      try {
        await client.query('begin');
        const out = await fn({
          query: async <R = Record<string, unknown>>(sql: string, params: SqlParam[] = []) => (await client.query(sql, params)).rows as R[],
        });
        await client.query('commit');
        return out;
      } catch (e) {
        await client.query('rollback').catch((err: Error) => (broken = err));
        throw e;
      } finally {
        client.release(broken);
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

/** Ouvre la base configurée (DATABASE_URL, sinon PGlite) sans rien y appliquer. */
export async function openConfiguredDb(): Promise<Db> {
  if (serverEnv.databaseUrl) return createPostgresDb(serverEnv.databaseUrl);
  if (process.env.VERCEL) throw new Error('DATABASE_URL est obligatoire en ligne (Supabase → Connect → Transaction pooler).');
  return createDb(serverEnv.pgliteDir);
}

let current: Db | null = null;
let initializing: Promise<Db> | null = null;

/** Base de l'application. En local, elle est migrée et remplie au premier appel ; en ligne, c'est `pnpm db:migrate` qui s'en charge. */
export async function getDb(): Promise<Db> {
  if (current) return current;
  if (!initializing) {
    initializing = (async () => {
      const db = await openConfiguredDb();
      if (db.kind === 'pglite') {
        const { initDatabase } = await import('./migrate');
        await initDatabase(db);
      }
      current = db;
      return db;
    })().catch((e) => {
      initializing = null; // la requête suivante réessaiera
      throw e;
    });
  }
  return initializing;
}

/** Remplace l'instance courante (tests d'intégration avec base en mémoire). */
export function setDb(db: Db | null): void {
  current = db;
  initializing = null;
}

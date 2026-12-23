// Chargement de l'environnement serveur (fonctionne en dev Vite, en build Nitro, en scripts et en tests).

let loaded = false;
export function loadDotEnv(): void {
  if (loaded) return;
  loaded = true;
  try {
    // Node >= 20.12 : charge .env sans écraser les variables déjà définies.
    process.loadEnvFile?.('.env');
  } catch {
    // pas de fichier .env : les variables d'environnement suffisent
  }
}

loadDotEnv();

export function env(key: string, fallback = ''): string {
  loadDotEnv();
  const withPrefix = process.env[`NITRO_${key}`];
  if (withPrefix !== undefined && withPrefix !== '') return withPrefix;
  const raw = process.env[key];
  if (raw !== undefined && raw !== '') return raw;
  return fallback;
}

export function envNumber(key: string, fallback: number): number {
  const raw = env(key, '');
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

const DEV_SESSION_SECRET = 'dev-secret-jubensha-change-me';
const MIN_SECRET_LENGTH = 32;

/** Tarifs Claude en dollars par million de jetons (entrée, sortie), pour estimer le coût du Sage. */
const CLAUDE_PRICES: [prefix: string, input: number, output: number][] = [
  ['claude-haiku-5-5', 0.1, 0.5],
  ['claude-haiku-4-5', 1, 5],
  ['claude-sonnet-5', 2, 10],
  ['claude-opus-5-', 4, 20],
];

export function modelPrice(modelId: string): { input: number; output: number } {
  const id = modelId.replace(/^anthropic\//, '').replace(/(\d)\.(\d)/g, '$1-$2');
  const known = CLAUDE_PRICES.find(([prefix]) => id.startsWith(prefix));
  return {
    input: envNumber('GM_COST_INPUT_USD_PER_MTOK', known?.[1] ?? 0),
    output: envNumber('GM_COST_OUTPUT_USD_PER_MTOK', known?.[2] ?? 0),
  };
}

export const serverEnv = {
  get appUrl() {
    const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    return env('APP_URL', vercelHost ? `https://${vercelHost}` : 'http://localhost:3000').replace(/\/+$/, '');
  },
  /** Connexion Postgres de Supabase. Vide = base locale PGlite et sessions invités locales. */
  get databaseUrl() {
    return env('DATABASE_URL');
  },
  get supabaseUrl() {
    return env('SUPABASE_URL') || env('VITE_SUPABASE_URL');
  },
  get supabasePublishableKey() {
    return env('SUPABASE_PUBLISHABLE_KEY') || env('VITE_SUPABASE_PUBLISHABLE_KEY');
  },
  /** Signe les sessions invités locales (inutilisé avec Supabase, qui gère les siennes). */
  get sessionSecret() {
    const secret = env('SESSION_SECRET', DEV_SESSION_SECRET);
    if (process.env.NODE_ENV === 'production' && (secret === DEV_SESSION_SECRET || secret.length < MIN_SECRET_LENGTH)) {
      throw new Error(`NITRO_SESSION_SECRET doit contenir au moins ${MIN_SECRET_LENGTH} caractères aléatoires en production.`);
    }
    return secret;
  },
  get pgliteDir() {
    return env('PGLITE_DIR', '.data/pglite');
  },
  get gmProvider() {
    const raw = env('GM_PROVIDER', 'auto').toLowerCase();
    return ['auto', 'anthropic', 'gateway', 'offline'].includes(raw) ? raw : 'auto';
  },
  get gmModel() {
    return env('GM_MODEL', '');
  },
  get anthropicApiKey() {
    return process.env.ANTHROPIC_API_KEY || env('ANTHROPIC_API_KEY', '');
  },
  get gatewayApiKey() {
    return process.env.AI_GATEWAY_API_KEY || env('AI_GATEWAY_API_KEY', '');
  },
};

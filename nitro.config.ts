import { defineConfig } from 'nitro';

// Les réglages et secrets sont lus à l'exécution (server/lib/env.ts), jamais figés dans le build.
export default defineConfig({
  serverDir: './server',
  // Même version de Node que celle utilisée pour les tests.
  vercel: { functions: { runtime: 'nodejs24.x' } },
});

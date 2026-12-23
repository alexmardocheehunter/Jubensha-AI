// Recrée la base locale PGlite (.data/pglite) : shims + migrations + seed des scénarios intégrés.
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createDb } from '../server/lib/db';
import { initDatabase } from '../server/lib/migrate';
import { serverEnv } from '../server/lib/env';

const dir = serverEnv.pgliteDir;
if (dir !== 'memory://') {
  const abs = resolve(process.cwd(), dir);
  console.log(`Suppression de ${abs}…`);
  rmSync(abs, { recursive: true, force: true });
}

const db = await createDb(dir);
await initDatabase(db);
const stories = await db.query<{ slug: string; title: string; version: number }>(
  `select s.slug, s.title, sv.version from public.stories s join private.story_versions sv on sv.id = s.current_version_id`,
);
console.log('Base locale prête :');
for (const s of stories) console.log(`  - ${s.slug} « ${s.title} » (version ${s.version})`);
await db.close();

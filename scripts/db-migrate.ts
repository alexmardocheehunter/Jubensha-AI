// Applique les migrations manquantes et publie les scénarios intégrés (DATABASE_URL, sinon base locale PGlite).
import { openConfiguredDb } from '../server/lib/db';
import { initDatabase } from '../server/lib/migrate';

const db = await openConfiguredDb();
try {
  const applied = await initDatabase(db);
  console.log(`Base ${db.kind === 'postgres' ? 'Supabase' : 'locale'} à jour : ${applied.length ? applied.join(', ') : 'aucune nouvelle migration'}.`);
} finally {
  await db.close();
}

// pnpm admin:grant <e-mail ou identifiant> : donne le rôle admin à un compte existant.
// Arrêter le serveur de développement avant de l'utiliser sur la base locale (PGlite n'accepte qu'un programme à la fois).
import { openConfiguredDb } from '../server/lib/db';
import { initDatabase } from '../server/lib/migrate';

const target = process.argv[2] ?? '';
const isUuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(target);
if (!isUuid && !target.includes('@')) {
  console.error('Usage : pnpm admin:grant <e-mail ou identifiant utilisateur>');
  process.exit(1);
}

const db = await openConfiguredDb();
try {
  const local = db.kind === 'pglite';
  if (local) await initDatabase(db);
  if (local && !isUuid) throw new Error('En local, donne l’identifiant (user_id) renvoyé par POST /api/auth/guest.');
  const user = (
    await db.query<{ id: string; is_anonymous: boolean }>(`select id, is_anonymous from auth.users where ${isUuid ? 'id = $1' : 'lower(email) = lower($1)'}`, [target])
  )[0];
  if (!user) throw new Error('Aucun compte trouvé : il faut d’abord s’être connecté une fois.');
  if (user.is_anonymous) {
    if (!local) throw new Error('Un compte invité ne peut pas devenir admin : utilise un compte avec e-mail.');
    await db.query('update auth.users set is_anonymous = false where id = $1', [user.id]);
  }
  await db.query(`insert into public.profiles (id, role) values ($1, 'admin') on conflict (id) do update set role = 'admin'`, [user.id]);
  console.log(`✓ ${user.id} est administrateur.`);
} catch (e) {
  console.error(`✗ ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}

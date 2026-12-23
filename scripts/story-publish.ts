// pnpm story:publish <slug> : valide stories/<slug>/story.yaml et publie une nouvelle version immuable.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseStoryYaml, validateStory } from '../packages/story/src/index';
import { openConfiguredDb } from '../server/lib/db';
import { initDatabase, publishStory } from '../server/lib/migrate';

const slug = process.argv[2] ?? '';
const file = resolve(process.cwd(), 'stories', slug, 'story.yaml');
if (!/^[a-z0-9-]+$/.test(slug) || !existsSync(file)) {
  console.error('Usage : pnpm story:publish <slug> (le fichier stories/<slug>/story.yaml doit exister)');
  process.exit(1);
}
const { ok, story, errors } = validateStory(parseStoryYaml(readFileSync(file, 'utf8')));
if (!ok || !story || story.slug !== slug) {
  console.error(`✗ ${file}`);
  for (const err of ok ? [`le slug du contenu est « ${story?.slug} »`] : errors) console.error(`  - ${err}`);
  process.exit(1);
}

const db = await openConfiguredDb();
try {
  if (db.kind === 'pglite') await initDatabase(db);
  const res = await db.tx((q) => publishStory(q, story));
  console.log(res.created ? `✓ ${slug} : version ${res.version} publiée.` : `✓ ${slug} : contenu inchangé (version ${res.version}).`);
} finally {
  await db.close();
}

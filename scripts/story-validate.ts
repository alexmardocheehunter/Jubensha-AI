import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { listStoryDirs, parseStoryYaml, validateStory } from '../packages/story/src/index';

const root = process.cwd();
const args = process.argv.slice(2);
const files = args.length > 0 ? args.map((a) => resolve(root, a)) : listStoryDirs(resolve(root, 'stories'));

if (files.length === 0) {
  console.error('Aucun scénario trouvé dans stories/*/story.yaml');
  process.exit(1);
}

let failed = 0;
for (const file of files) {
  let parsed: unknown;
  try {
    parsed = parseStoryYaml(readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`✗ ${file}\n  YAML illisible : ${(e as Error).message}`);
    failed++;
    continue;
  }
  const res = validateStory(parsed);
  if (res.ok && res.story) {
    const s = res.story;
    console.log(
      `✓ ${s.slug} — ${s.title} (${s.characters.length} personnages, ${s.clues.length} indices, ${s.steps.length} étapes, ${s.players.min}-${s.players.max} joueurs)`,
    );
  } else {
    failed++;
    console.error(`✗ ${file}`);
    for (const err of res.errors) console.error(`  - ${err}`);
  }
}

if (failed > 0) {
  console.error(`\n${failed} scénario(s) invalide(s).`);
  process.exit(1);
}
console.log(`\n${files.length} scénario(s) valide(s).`);

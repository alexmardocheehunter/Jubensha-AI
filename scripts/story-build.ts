import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertValidStory,
  canonicalJson,
  listStoryDirs,
  parseStoryYaml,
  storyContentHash,
} from '../packages/story/src/index';

const root = process.cwd();
const files = listStoryDirs(resolve(root, 'stories'));
const stories = files.map((f) => assertValidStory(parseStoryYaml(readFileSync(f, 'utf8'))));

const out = `// Généré par \`pnpm story:build\` à partir de stories/<slug>/story.yaml.
// Ne pas modifier à la main : éditer le YAML puis relancer le script.
import type { Story } from './schema';

export const BUILTIN_STORIES: Story[] = ${JSON.stringify(stories, null, 2)} as unknown as Story[];

export const BUILTIN_STORY_HASHES: Record<string, string> = ${JSON.stringify(
  Object.fromEntries(stories.map((s) => [s.slug, storyContentHash(s)])),
  null,
  2,
)};

export const BUILTIN_STORY_SLUG = ${JSON.stringify(stories[0]?.slug ?? '')};
export const BUILTIN_STORY: Story = BUILTIN_STORIES[0] as Story;
`;

const target = resolve(root, 'packages/story/src/builtin.ts');
writeFileSync(target, out, 'utf8');
console.log(`✓ ${stories.length} scénario(s) compilé(s) dans packages/story/src/builtin.ts`);
for (const s of stories) console.log(`  - ${s.slug} (${storyContentHash(s).slice(0, 12)}…, ${canonicalJson(s).length} octets)`);

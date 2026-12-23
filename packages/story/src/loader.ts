import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { StorySchema, type Story } from './schema';
import { assertValidStory, validateStory } from './validate';

/** JSON canonique (clés triées) pour un hachage stable du contenu. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

export function storyContentHash(story: Story): string {
  return createHash('sha256').update(canonicalJson(story)).digest('hex');
}

export function parseStoryYaml(source: string): unknown {
  return parseYaml(source);
}

export function loadStoryFromFile(filePath: string): Story {
  const raw = readFileSync(filePath, 'utf8');
  return assertValidStory(parseStoryYaml(raw));
}

export function listStoryDirs(storiesRoot: string): string[] {
  if (!existsSync(storiesRoot)) return [];
  return readdirSync(storiesRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(storiesRoot, d.name, 'story.yaml')))
    .map((d) => join(storiesRoot, d.name, 'story.yaml'))
    .sort();
}

export { StorySchema, validateStory };

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BUILTIN_STORIES, projectStory, storyContentHash, type Story } from '@jubensha/story';
import type { Db, Queryable } from './db';

const SUPABASE_DIR = resolve(process.cwd(), 'supabase');

/** Applique les migrations SQL manquantes, précédées des shims locaux hors Supabase. Renvoie celles qui viennent d'être appliquées. */
export async function applyMigrations(db: Db): Promise<string[]> {
  await db.exec(`
    create schema if not exists private;
    create table if not exists private._local_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    );
  `);

  const applied = new Set((await db.query<{ name: string }>('select name from private._local_migrations')).map((r) => r.name));

  // Supabase fournit déjà auth, realtime et les rôles : les shims ne servent qu'en local.
  const files: { name: string; path: string }[] =
    db.kind === 'pglite' ? [{ name: '000_bootstrap_local', path: join(SUPABASE_DIR, 'bootstrap-local.sql') }] : [];
  const done: string[] = [];
  const migrationsDir = join(SUPABASE_DIR, 'migrations');
  if (existsSync(migrationsDir)) {
    for (const f of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
      files.push({ name: f, path: join(migrationsDir, f) });
    }
  }

  for (const file of files) {
    if (applied.has(file.name)) continue;
    const sql = readFileSync(file.path, 'utf8');
    try {
      await db.exec(sql);
    } catch (e) {
      throw new Error(`Échec de la migration ${file.name} : ${(e as Error).message}`);
    }
    await db.query('insert into private._local_migrations (name) values ($1) on conflict do nothing', [file.name]);
    done.push(file.name);
  }
  return done;
}

/** Publie (ou met à jour) un scénario : nouvelle version immuable si le contenu a changé. */
export async function publishStory(q: Queryable, story: Story, opts: { activate?: boolean } = {}): Promise<{ story_id: string; version_id: string; version: number; created: boolean }> {
  const hash = storyContentHash(story);
  const existingStory = (await q.query<{ id: string; current_version_id: string | null }>('select id, current_version_id from public.stories where slug = $1', [story.slug]))[0];

  let storyId: string;
  if (existingStory) {
    storyId = existingStory.id;
    await q.query(
      `update public.stories set title=$2, summary=$3, location=$4, duration_min=$5, min_players=$6, max_players=$7, difficulty=$8, access=$9
       where id=$1`,
      [storyId, story.title, story.summary, story.location, story.duration_min, story.players.min, story.players.max, story.difficulty, story.access],
    );
  } else {
    const rows = await q.query<{ id: string }>(
      `insert into public.stories (slug, title, summary, location, duration_min, min_players, max_players, difficulty, access, is_active)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,false) returning id`,
      [story.slug, story.title, story.summary, story.location, story.duration_min, story.players.min, story.players.max, story.difficulty, story.access],
    );
    storyId = rows[0].id;
  }

  if (existingStory?.current_version_id) {
    const cur = (await q.query<{ content_hash: string; version: number }>('select content_hash, version from private.story_versions where id = $1', [existingStory.current_version_id]))[0];
    if (cur && cur.content_hash === hash) {
      if (opts.activate !== false) await q.query('update public.stories set is_active = true where id = $1', [storyId]);
      return { story_id: storyId, version_id: existingStory.current_version_id, version: cur.version, created: false };
    }
  }

  const nextVersion = ((await q.query<{ v: number }>('select coalesce(max(version), 0)::int as v from private.story_versions where story_id = $1', [storyId]))[0]?.v ?? 0) + 1;
  const versionRows = await q.query<{ id: string }>(
    `insert into private.story_versions (story_id, version, schema_version, content, content_hash)
     values ($1,$2,$3,$4::jsonb,$5) returning id`,
    [storyId, nextVersion, story.schema_version, JSON.stringify(story), hash],
  );
  const versionId = versionRows[0].id;
  const proj = projectStory(story);

  for (const c of proj.publicCharacters) {
    await q.query(
      `insert into public.story_characters_public (story_version_id, character_id, name, short_name, role, public_text, art)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [versionId, c.id, c.name, c.short_name, c.role, c.public_text, JSON.stringify(c.art)],
    );
  }
  for (const c of proj.privateCharacters) {
    await q.query(
      `insert into private.story_characters_private (story_version_id, character_id, secret, objective, relations, allow_duplicate)
       values ($1,$2,$3,$4,$5::jsonb,$6)`,
      [versionId, c.character_id, c.secret, c.objective, JSON.stringify(c.relations), c.allow_duplicate],
    );
  }
  for (const c of proj.clues) {
    await q.query(
      `insert into private.story_clues (story_version_id, clue_id, title, body, scope, unlock, sort_order)
       values ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,
      [versionId, c.clue_id, c.title, c.body, JSON.stringify(c.scope), JSON.stringify(c.unlock), c.sort_order],
    );
  }

  await q.query('update public.stories set current_version_id = $2, is_active = $3 where id = $1', [storyId, versionId, opts.activate !== false]);
  return { story_id: storyId, version_id: versionId, version: nextVersion, created: true };
}

/** Publie les scénarios intégrés jamais publiés. Une version plus récente publiée à la main n'est jamais remplacée. */
export async function seedBuiltinStories(db: Db): Promise<void> {
  for (const story of BUILTIN_STORIES) {
    const known = await db.query(
      'select 1 from private.story_versions sv join public.stories s on s.id = sv.story_id where s.slug = $1 and sv.content_hash = $2',
      [story.slug, storyContentHash(story)],
    );
    if (known[0]) continue;
    await db.tx((q) => publishStory(q, story));
  }
}

export async function initDatabase(db: Db, opts: { seed?: boolean } = {}): Promise<string[]> {
  const applied = await applyMigrations(db);
  if (opts.seed !== false) await seedBuiltinStories(db);
  return applied;
}

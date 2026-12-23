import { StorySchema, toPublicStory, validateStory } from '@jubensha/story';
import type { StoryDetail, StorySummary } from '@jubensha/shared';
import type { Db } from '../lib/db';
import { ApiException, notFound } from '../lib/http';
import { parseStoryContent } from './games';
import { publishStory } from '../lib/migrate';

interface StoryRow {
  id: string;
  slug: string;
  title: string;
  summary: string;
  location: string;
  duration_min: number;
  min_players: number;
  max_players: number;
  difficulty: number;
  access: 'free' | 'paid';
  is_active: boolean;
  current_version_id: string | null;
  content: unknown;
}

export async function listStories(db: Db): Promise<StorySummary[]> {
  const rows = await db.query<StoryRow>(
    `select s.id, s.slug, s.title, s.summary, s.location, s.duration_min, s.min_players, s.max_players, s.difficulty, s.access, s.is_active, s.current_version_id, sv.content
     from public.stories s join private.story_versions sv on sv.id = s.current_version_id
     where s.is_active = true order by s.created_at asc`,
  );
  return rows.map((r) => ({
    slug: r.slug,
    title: r.title,
    summary: r.summary,
    duration_min: r.duration_min,
    min_players: r.min_players,
    max_players: r.max_players,
    difficulty: r.difficulty,
    access: r.access,
    cover_url: null,
  }));
}

export async function getStoryBySlug(db: Db, slug: string): Promise<StoryDetail> {
  const rows = await db.query<StoryRow>(
    `select s.id, s.slug, s.title, s.summary, s.location, s.duration_min, s.min_players, s.max_players, s.difficulty, s.access, s.is_active, s.current_version_id, sv.content
     from public.stories s join private.story_versions sv on sv.id = s.current_version_id
     where s.slug = $1 and s.is_active = true`,
    [slug],
  );
  const row = rows[0];
  if (!row) throw notFound('Aventure introuvable.');
  return toPublicStory(parseStoryContent(row.content));
}

interface AdminPublishInput {
  slugOrId: string;
  content: unknown;
}

/** Publication admin : valide le contenu (422 invalid_story) puis crée une version immuable. */
export async function adminPublishStory(db: Db, input: AdminPublishInput) {
  const validation = validateStory(input.content);
  if (!validation.ok || !validation.story) {
    throw new ApiException(422, 'invalid_story', 'Le scénario est invalide.', validation.errors);
  }
  const story = validation.story;
  return db.tx(async (q) => {
    const rows = await q.query<{ id: string; slug: string }>(
      `select id, slug from public.stories where id::text = $1 or slug = $1 or slug = $2 limit 1`,
      [input.slugOrId, story.slug],
    );
    let storyId: string;
    if (rows[0]) {
      storyId = rows[0].id;
      if (rows[0].slug !== story.slug && input.slugOrId !== story.slug) {
        // On autorise la mise à jour par identifiant tant que le slug du contenu correspond.
        throw new ApiException(422, 'invalid_story', 'Le slug du contenu ne correspond pas à l’enquête publiée.', [`slug attendu : ${rows[0].slug}`]);
      }
      await q.query('update public.stories set slug = $2 where id = $1', [storyId, story.slug]);
    } else {
      const created = await publishStory(q, story, { activate: false });
      return { story_id: created.story_id, slug: story.slug, version: created.version, created: created.created };
    }
    const published = await publishStory(q, story);
    return { story_id: published.story_id, slug: story.slug, version: published.version, created: published.created };
  });
}

export async function adminCreateStory(db: Db, content: unknown) {
  const parsed = StorySchema.safeParse(content);
  const slug = parsed.success ? parsed.data.slug : typeof (content as { slug?: string })?.slug === 'string' ? (content as { slug: string }).slug : '';
  if (!slug || !/^[a-z0-9-]{2,60}$/.test(slug)) {
    throw new ApiException(422, 'invalid_story', 'Le scénario est invalide.', ['slug manquant ou invalide']);
  }
  return adminPublishStory(db, { slugOrId: slug, content });
}

export async function adminStats(db: Db) {
  const games = await db.query<{ total: number; completed: number; active: number; cost: string | number }>(
    `select count(*)::int as total,
            count(*) filter (where g.id in (select game_id from public.game_results))::int as completed,
            count(*) filter (where g.is_active)::int as active,
            coalesce(sum(g.ai_cost_estimate), 0) as cost
     from public.games g`,
  );
  const ai = await db.query<{ interactions: number; avg_latency: number | null }>(
    `select count(*)::int as interactions, avg(latency_ms)::int as avg_latency from public.ai_interactions`,
  );
  const byStory = await db.query<{ slug: string; title: string; games: number; completed: number; ai_cost: string | number }>(
    `select s.slug, s.title,
            count(g.id)::int as games,
            count(g.id) filter (where exists (select 1 from public.game_results r where r.game_id = g.id))::int as completed,
            coalesce(sum(g.ai_cost_estimate), 0) as ai_cost
     from public.stories s
     left join private.story_versions sv on sv.story_id = s.id
     left join public.games g on g.story_version_id = sv.id
     group by s.id, s.slug, s.title order by s.created_at asc`,
  );
  const g = games[0];
  const totalCost = Number(g?.cost ?? 0);
  const totalGames = g?.total ?? 0;
  const avgPerGame = totalGames > 0 ? totalCost / totalGames : 0;
  return {
    games_total: totalGames,
    games_completed: g?.completed ?? 0,
    games_active: g?.active ?? 0,
    ai_interactions: ai[0]?.interactions ?? 0,
    ai_avg_latency_ms: ai[0]?.avg_latency ?? 0,
    ai_cost_total: totalCost,
    ai_cost_avg_per_game: avgPerGame,
    stories: byStory.map((s) => ({
      slug: s.slug,
      title: s.title,
      games: s.games,
      completed: s.completed,
      ai_cost: Number(s.ai_cost ?? 0),
      ai_cost_avg_per_game: s.games > 0 ? Number(s.ai_cost ?? 0) / s.games : 0,
    })),
  };
}

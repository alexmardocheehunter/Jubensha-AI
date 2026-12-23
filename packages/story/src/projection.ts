import type { PublicCharacter, PublicStep, StoryDetail, StorySummary } from '@jubensha/shared';
import type { Story } from './schema';

export interface StoryProjection {
  publicCharacters: PublicCharacter[];
  privateCharacters: {
    character_id: string;
    secret: string;
    objective: string | null;
    relations: Record<string, string>;
    allow_duplicate: boolean;
  }[];
  clues: {
    clue_id: string;
    title: string;
    body: string;
    scope: unknown;
    unlock: unknown;
    sort_order: number;
  }[];
  steps: PublicStep[];
  gmSuggestions: string[];
}

/** Projette un scénario validé vers les tables de lecture (public / privé). */
export function projectStory(story: Story): StoryProjection {
  return {
    publicCharacters: story.characters.map((c) => ({
      id: c.id,
      name: c.name,
      short_name: c.short_name,
      role: c.role,
      public_text: c.public,
      art: c.art ?? null,
    })),
    privateCharacters: story.characters.map((c) => ({
      character_id: c.id,
      secret: c.secret,
      objective: c.objective,
      relations: c.relations,
      allow_duplicate: c.allow_duplicate,
    })),
    clues: story.clues.map((c, i) => ({
      clue_id: c.id,
      title: c.title,
      body: c.body,
      scope: c.scope,
      unlock: c.unlock,
      sort_order: i,
    })),
    steps: story.steps.map((s) => ({
      id: s.id,
      phase: s.phase,
      label: s.label,
      mission: s.mission,
      duration_min: s.duration_min,
    })),
    gmSuggestions: story.gm_suggestions,
  };
}

export function storySummaryToPublic(story: Story): StorySummary {
  return {
    slug: story.slug,
    title: story.title,
    summary: story.summary,
    duration_min: story.duration_min,
    min_players: story.players.min,
    max_players: story.players.max,
    difficulty: story.difficulty,
    access: story.access,
    cover_url: null,
  };
}

export function storyToDetail(story: Story): StoryDetail {
  const proj = projectStory(story);
  return {
    ...storySummaryToPublic(story),
    location: story.location,
    characters: proj.publicCharacters,
    clues_count: story.clues.length,
    steps: proj.steps,
    gm_suggestions: story.gm_suggestions,
  };
}

/** Espace public d'un scénario : tout ce qui peut être envoyé au navigateur. */
export function toPublicStory(story: Story): StoryDetail {
  return storyToDetail(story);
}

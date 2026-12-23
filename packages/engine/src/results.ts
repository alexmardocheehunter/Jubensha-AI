import type { RevealItem, RevealCulpritItem, RevealTimelineItem, RevealSecretsItem } from '@jubensha/shared';
import type { Story, Character } from '@jubensha/story';
import type { EngineContext, EnginePlayer, EngineResults, EngineTitleResult, EngineVote } from './types';

export function toPublicCharacter(c: Character) {
  return {
    id: c.id,
    name: c.name,
    short_name: c.short_name,
    role: c.role,
    public_text: c.public,
    art: c.art ?? null,
  };
}

export function playingPlayers(players: EnginePlayer[]): EnginePlayer[] {
  return players.filter((p) => p.is_playing);
}

export function correctVotes(story: Story, votes: EngineVote[]): EngineVote[] {
  return votes
    .filter((v) => v.accused_character_id === story.truth.culprit)
    .slice()
    .sort((a, b) => {
      const d = a.created_at.localeCompare(b.created_at);
      return d !== 0 ? d : a.voter_player_id.localeCompare(b.voter_player_id);
    });
}

/** Calcule les distinctions de fin de partie selon les règles déclarées par le scénario. */
export function computeTitles(ctx: EngineContext): EngineTitleResult[] {
  const { story, votes, players } = ctx;
  const playing = playingPlayers(players);
  const byId = new Map(playing.map((p) => [p.id, p]));
  const culprits = correctVotes(story, votes);
  const awarded = new Set<string>();
  const results: EngineTitleResult[] = [];

  const candidates: Record<string, string | null> = {
    first_correct_vote: culprits[0]?.voter_player_id ?? null,
    most_accused_innocent: null,
    culprit_player: playing.find((p) => p.character_id === story.truth.culprit)?.id ?? null,
  };

  // Personnage innocent le plus accusé (égalité : ordre du scénario).
  const counts = new Map<string, number>();
  for (const v of votes) {
    if (v.accused_character_id === story.truth.culprit) continue;
    counts.set(v.accused_character_id, (counts.get(v.accused_character_id) ?? 0) + 1);
  }
  let bestChar: string | null = null;
  let bestCount = 0;
  for (const c of story.characters) {
    const n = counts.get(c.id) ?? 0;
    if (n > bestCount) {
      bestCount = n;
      bestChar = c.id;
    }
  }
  if (bestChar) {
    candidates.most_accused_innocent = playing.find((p) => p.character_id === bestChar)?.id ?? null;
  }

  for (const def of story.titles) {
    const playerId = candidates[def.rule];
    if (!playerId || awarded.has(playerId)) continue;
    const player = byId.get(playerId);
    if (!player) continue;
    awarded.add(playerId);
    results.push({ pseudo: player.pseudo, title_id: def.id, label: def.label });
  }
  return results;
}

export function computeResults(ctx: EngineContext, completedAt: Date): EngineResults {
  const { story, votes, players, state } = ctx;
  const playing = playingPlayers(players);
  const correct = correctVotes(story, votes);
  const start = state.started_at ? Date.parse(state.started_at) : completedAt.getTime();
  const durationSec = Math.max(0, Math.round((completedAt.getTime() - start) / 1000));
  return {
    correct_count: correct.length,
    total_players: playing.length,
    duration_sec: durationSec,
    titles: computeTitles(ctx),
  };
}

export function buildRevealItem(story: Story, ctx: EngineContext, kind: 'culprit' | 'timeline' | 'secrets'): RevealItem {
  if (kind === 'culprit') {
    const culprit = story.characters.find((c) => c.id === story.truth.culprit);
    if (!culprit) throw new Error(`Coupable introuvable dans le scénario : ${story.truth.culprit}`);
    const counts = new Map<string, number>();
    for (const v of ctx.votes) counts.set(v.accused_character_id, (counts.get(v.accused_character_id) ?? 0) + 1);
    const voteRows = story.characters
      .map((c, index) => ({
        character_id: c.id,
        name: c.name,
        short_name: c.short_name,
        count: counts.get(c.id) ?? 0,
        index,
      }))
      .sort((a, b) => b.count - a.count || a.index - b.index)
      .map(({ index: _index, ...rest }) => rest);
    const item: RevealCulpritItem = {
      kind: 'culprit',
      character: toPublicCharacter(culprit),
      explanation: story.truth.explanation,
      correct_count: correctVotes(story, ctx.votes).length,
      total_players: playingPlayers(ctx.players).length,
      votes: voteRows,
    };
    return item;
  }
  if (kind === 'timeline') {
    const item: RevealTimelineItem = {
      kind: 'timeline',
      entries: story.truth.timeline.map((t) => ({ at: t.at, text: t.text })),
    };
    return item;
  }
  const item: RevealSecretsItem = {
    kind: 'secrets',
    items: story.characters.map((c) => ({ character: toPublicCharacter(c), secret: c.secret })),
  };
  return item;
}

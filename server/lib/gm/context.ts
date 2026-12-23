import type { GmReply } from '@jubensha/shared';
import type { Step, Story } from '@jubensha/story';
import type { Db } from '../db';
import { parseJson, parseStoryContent } from '../../services/games';

export interface GmContext {
  gameId: string;
  storyTitle: string;
  storySummary: string;
  storyLocation: string;
  step: Step | undefined;
  stepLabel: string;
  status: string;
  truthRevealed: boolean;
  publicCharacters: { id: string; name: string; short_name: string; role: string; public_text: string }[];
  myCharacter: { id: string; name: string; role: string; public_text: string; secret: string; objective: string | null } | null;
  publicClues: { clue_id: string; title: string; body: string }[];
  personalClues: { clue_id: string; title: string; body: string }[];
  visibleClues: { clue_id: string; title: string; body: string }[];
  visibleClueIds: string[];
  visibleText: string;
  gmFacts: string[];
  gmForbidden: string[];
  history: { question: string; reply: GmReply }[];
  suggestions: string[];
  fallbackLines: string[];
  otherSecrets: { character_id: string; short_name: string; secret: string }[];
  culprit: { id: string; name: string; short_name: string } | null;
  storiesForbidden: string[];
}

/**
 * Contexte autorisé du maître du jeu IA (section 17.1) : construit par le serveur.
 * Avant la phase de révélation, la vérité canonique et les secrets des autres joueurs
 * ne sont jamais inclus dans le contexte transmis au modèle.
 */
export async function buildGmContext(db: Db, input: { gameId: string; playerId: string }): Promise<GmContext> {
  const gameRows = await db.query<{
    id: string;
    content: unknown;
    story_title: string;
    status: string;
    step_id: string | null;
  }>(
    `select g.id, sv.content, s.title as story_title, gs.status, gs.step_id
     from public.games g
     join private.story_versions sv on sv.id = g.story_version_id
     join public.stories s on s.id = sv.story_id
     join public.game_state gs on gs.game_id = g.id
     where g.id = $1`,
    [input.gameId],
  );
  const game = gameRows[0];
  if (!game) throw new Error('Partie introuvable pour le contexte IA.');
  const story: Story = parseStoryContent(game.content);
  const step = story.steps.find((s) => s.id === game.step_id);
  const truthRevealed = game.status === 'revealing' || game.status === 'completed';

  const roleRows = await db.query<{ character_id: string }>('select character_id from private.player_roles where game_player_id = $1', [input.playerId]);
  const characterId = roleRows[0]?.character_id ?? null;
  const charDef = characterId ? story.characters.find((c) => c.id === characterId) : undefined;

  const discoveries = await db.query<{ clue_id: string; game_player_id: string | null }>(
    `select clue_id, game_player_id from public.player_discoveries
     where game_id = $1 and (game_player_id is null or game_player_id = $2)
     order by discovered_at asc, clue_id asc`,
    [input.gameId, input.playerId],
  );
  const findClue = (id: string) => story.clues.find((c) => c.id === id);
  const publicClues: GmContext['publicClues'] = [];
  const personalClues: GmContext['personalClues'] = [];
  for (const d of discoveries) {
    const clue = findClue(d.clue_id);
    if (!clue) continue;
    const row = { clue_id: clue.id, title: clue.title, body: clue.body };
    if (d.game_player_id === null) publicClues.push(row);
    else personalClues.push(row);
  }
  const visibleClues = [...publicClues, ...personalClues];
  const visibleText = visibleClues.map((c) => `${c.title}. ${c.body}`).join('\n');

  const historyRows = await db.query<{ question: string; reply: unknown }>(
    `select question, reply from public.ai_interactions
     where game_id = $1 and game_player_id = $2
     order by created_at desc limit 6`,
    [input.gameId, input.playerId],
  );
  const history = historyRows
    .map((h) => ({ question: h.question, reply: parseJson<GmReply | null>(h.reply, null) }))
    .filter((h): h is { question: string; reply: GmReply } => !!h.reply)
    .reverse();

  const culpritDef = story.characters.find((c) => c.id === story.truth.culprit);
  const others = truthRevealed
    ? []
    : story.characters
        .filter((c) => c.id !== characterId)
        .map((c) => ({ character_id: c.id, short_name: c.short_name, secret: c.secret }));

  const storyForbidden: string[] = [];
  if (!truthRevealed && culpritDef) {
    for (const name of [culpritDef.name, culpritDef.short_name, culpritDef.id]) {
      storyForbidden.push(name);
    }
  }

  return {
    gameId: input.gameId,
    storyTitle: game.story_title,
    storySummary: story.summary,
    storyLocation: story.location,
    step,
    stepLabel: step?.label ?? 'Enquête',
    status: game.status,
    truthRevealed,
    publicCharacters: story.characters.map((c) => ({ id: c.id, name: c.name, short_name: c.short_name, role: c.role, public_text: c.public })),
    myCharacter: charDef
      ? { id: charDef.id, name: charDef.name, role: charDef.role, public_text: charDef.public, secret: charDef.secret, objective: charDef.objective }
      : null,
    publicClues,
    personalClues,
    visibleClues,
    visibleClueIds: visibleClues.map((c) => c.clue_id),
    visibleText,
    gmFacts: step?.gm_notes?.facts ?? [],
    gmForbidden: step?.gm_notes?.forbidden ?? [],
    history,
    suggestions: story.gm_suggestions,
    fallbackLines: story.gm_fallback,
    otherSecrets: others,
    culprit: culpritDef ? { id: culpritDef.id, name: culpritDef.name, short_name: culpritDef.short_name } : null,
    storiesForbidden: storyForbidden,
  };
}

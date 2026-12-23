import { randomUUID } from 'node:crypto';
import { generateText, Output, NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGateway } from '@ai-sdk/gateway';
import { GmReplySchema, type AiHistoryItem, type GmReply } from '@jubensha/shared';
import type { Db } from '../db';
import { modelPrice, serverEnv } from '../env';
import { ApiException, conflict, forbidden, notFound } from '../http';
import { parseJson } from '../../services/games';
import { buildGmContext, type GmContext } from './context';
import { guardReply } from './guard';
import { offlineReply } from './offline';
import { GM_SYSTEM_PROMPT, buildPrompt } from './prompt';

export const GM_LIMITS = { perStep: 8, perGame: 25, timeoutMs: 12_000, maxQuestionLength: 280 };

const DEFAULT_CLAUDE_MODEL = 'claude-haiku-4-5-20251001';
/** Durée de vie du verrou : au-delà du délai maximal d'une réponse, même si l'instance s'est arrêtée. */
const LOCK_SECONDS = 60;
/** Couvre la réponse et, sur les modèles récents, la réflexion ; seuls les jetons produits sont facturés. */
const MAX_OUTPUT_TOKENS = 4000;

/** Réserve la question en cours du joueur ; renvoie de quoi la libérer, ou null si une autre est déjà en cours. */
async function acquireLock(db: Db, playerId: string): Promise<(() => Promise<void>) | null> {
  const token = randomUUID();
  const rows = await db.query(
    `insert into private.ai_locks as l (game_player_id, token, expires_at)
     values ($1, $2, now() + make_interval(secs => $3))
     on conflict (game_player_id) do update set token = excluded.token, expires_at = excluded.expires_at
       where l.expires_at < now()
     returning 1`,
    [playerId, token, LOCK_SECONDS],
  );
  if (!rows[0]) return null;
  return async () => {
    await db
      .query('delete from private.ai_locks where game_player_id = $1 and token = $2', [playerId, token])
      .catch((e: Error) => console.warn('[gm] verrou non libéré, il expirera seul :', e.message));
  };
}

export function gmProviderInfo(): { provider: 'anthropic' | 'gateway' | 'offline'; modelId: string } {
  const wanted = serverEnv.gmProvider;
  const gatewayKey = serverEnv.gatewayApiKey;
  const anthropicKey = serverEnv.anthropicApiKey;
  const configuredModel = serverEnv.gmModel;

  if (wanted === 'offline') return { provider: 'offline', modelId: 'offline-sage' };
  if (wanted === 'gateway' && gatewayKey && configuredModel) return { provider: 'gateway', modelId: configuredModel };
  if (wanted === 'anthropic' && anthropicKey) {
    return { provider: 'anthropic', modelId: (configuredModel || DEFAULT_CLAUDE_MODEL).replace(/^anthropic\//, '') };
  }
  if (wanted === 'auto') {
    if (gatewayKey && configuredModel) return { provider: 'gateway', modelId: configuredModel };
    if (anthropicKey) return { provider: 'anthropic', modelId: (configuredModel || DEFAULT_CLAUDE_MODEL).replace(/^anthropic\//, '') };
  }
  return { provider: 'offline', modelId: 'offline-sage' };
}

interface LlmOutcome {
  reply: GmReply;
  rawOutput: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  modelId: string;
}

async function callLlm(ctx: GmContext, question: string): Promise<LlmOutcome> {
  const info = gmProviderInfo();
  const started = Date.now();
  const abortSignal = AbortSignal.timeout(GM_LIMITS.timeoutMs);
  const model =
    info.provider === 'gateway'
      ? createGateway({ apiKey: serverEnv.gatewayApiKey })(info.modelId)
      : createAnthropic({ apiKey: serverEnv.anthropicApiKey })(info.modelId);

  const result = await generateText({
    model,
    instructions: GM_SYSTEM_PROMPT,
    prompt: buildPrompt(ctx, question),
    output: Output.object({ schema: GmReplySchema }),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    abortSignal,
    // Réponses courtes et attendues autour de la table : effort bas sur les modèles qui le prennent en charge.
    ...(/claude-(haiku|sonnet)-4[-.]5|claude-3/.test(info.modelId) ? {} : { providerOptions: { anthropic: { effort: 'low' as const } } }),
  });
  if (!result.output) throw new NoOutputGeneratedError({ message: 'Sortie structurée vide.' });
  return {
    reply: result.output,
    rawOutput: JSON.stringify(result.output),
    inputTokens: result.usage?.inputTokens ?? 0,
    outputTokens: result.usage?.outputTokens ?? 0,
    latencyMs: Date.now() - started,
    modelId: info.modelId,
  };
}

function estimateCost(modelId: string, inputTokens: number, outputTokens: number): number {
  const price = modelPrice(modelId);
  return Number(((inputTokens * price.input + outputTokens * price.output) / 1_000_000).toFixed(6));
}

async function loadAskContext(db: Db, input: { userId: string; gameId: string }) {
  const rows = await db.query<{
    id: string;
    status: string;
    step_id: string | null;
    game_player_id: string;
    is_active: boolean;
  }>(
    `select g.id, gs.status, gs.step_id, gp.id as game_player_id, g.is_active
     from public.games g
     join public.game_state gs on gs.game_id = g.id
     join public.game_players gp on gp.game_id = g.id and gp.user_id = $2
     where g.id = $1`,
    [input.gameId, input.userId],
  );
  if (!rows[0]) {
    const exists = await db.query('select 1 from public.games where id = $1', [input.gameId]);
    if (!exists[0]) throw notFound('Partie introuvable.');
    throw forbidden('Tu n’es pas membre de cette partie.', 'not_member');
  }
  return rows[0];
}

export interface AskResult {
  reply: GmReply;
  remaining: number;
  mode: 'llm' | 'offline';
  model_id: string;
}

/** Pose une question au Sage : quotas, verrou 1 question à la fois, garde-fous, journalisation et coût. */
export async function askGm(db: Db, input: { userId: string; gameId: string; question: string }): Promise<AskResult> {
  const question = input.question.trim();
  const game = await loadAskContext(db, input);
  if (!['in_progress', 'paused', 'voting'].includes(game.status)) {
    throw conflict('invalid_transition', 'Le Sage répond pendant l’enquête et le conseil.');
  }
  const playerId = game.game_player_id;
  const release = await acquireLock(db, playerId);
  if (!release) {
    throw conflict('busy', 'Le Sage réfléchit déjà à ta question précédente. Patiente un instant.');
  }

  try {
    const counts = await db.query<{ total: number; step_count: number }>(
      `select count(*)::int as total,
              count(*) filter (where step_id is not distinct from $3)::int as step_count
       from public.ai_interactions where game_id = $1 and game_player_id = $2`,
      [input.gameId, playerId, game.step_id],
    );
    const total = counts[0]?.total ?? 0;
    const stepCount = counts[0]?.step_count ?? 0;
    if (stepCount >= GM_LIMITS.perStep) {
      throw new ApiException(429, 'quota', `Tu as posé ${GM_LIMITS.perStep} questions au Sage pour cette étape. Garde les autres pour la suite !`);
    }
    if (total >= GM_LIMITS.perGame) {
      throw new ApiException(429, 'quota', `Tu as atteint la limite de ${GM_LIMITS.perGame} questions au Sage pour cette partie.`);
    }

    const ctx = await buildGmContext(db, { gameId: input.gameId, playerId });
    const info = gmProviderInfo();
    let mode: 'llm' | 'offline' = 'offline';
    let modelId = 'offline-sage';
    let inputTokens = 0;
    let outputTokens = 0;
    let latencyMs = 0;
    let rawOutput: string | null = null;
    const started = Date.now();

    let finalReply: GmReply | null = null;
    if (info.provider !== 'offline') {
      try {
        const outcome = await callLlm(ctx, question);
        const guarded = guardReply(outcome.reply, ctx);
        finalReply = guarded.reply;
        mode = 'llm';
        modelId = outcome.modelId;
        inputTokens = outcome.inputTokens;
        outputTokens = outcome.outputTokens;
        latencyMs = outcome.latencyMs;
        rawOutput = outcome.rawOutput;
      } catch (e) {
        // 1. Schéma / erreur / délai : réponse de secours écrite dans le scénario, jamais de texte non validé.
        if (!(e instanceof NoObjectGeneratedError) && !(e instanceof NoOutputGeneratedError)) {
          console.warn('[gm] échec du fournisseur, bascule hors-ligne :', (e as Error)?.name, (e as Error)?.message?.slice(0, 200));
        }
        mode = 'offline';
        modelId = 'offline-sage';
        latencyMs = Date.now() - started;
      }
    }

    if (mode === 'offline' || !finalReply) {
      const offline = offlineReply(ctx, question);
      const guarded = guardReply(offline, ctx);
      finalReply = guarded.reply;
      rawOutput = JSON.stringify(offline);
    }
    const replyToSave: GmReply = finalReply;

    const cost = estimateCost(modelId, inputTokens, outputTokens);
    const stepId = game.step_id;

    await db.tx(async (q) => {
      const inserted = await q.query<{ id: string }>(
        `insert into public.ai_interactions (game_id, game_player_id, step_id, question, reply, safety_status, model_id, input_tokens, output_tokens, cost_estimate, latency_ms)
         values ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11) returning id`,
        [
          input.gameId,
          playerId,
          stepId,
          question,
          JSON.stringify(replyToSave),
          replyToSave.safety_status,
          modelId,
          inputTokens,
          outputTokens,
          cost,
          latencyMs,
        ],
      );
      const interactionId = inserted[0].id;
      await q.query(
        `insert into private.ai_interactions_raw (interaction_id, context, raw_output) values ($1, $2::jsonb, $3)`,
        [
          interactionId,
          JSON.stringify({
            story: ctx.storyTitle,
            step: ctx.stepLabel,
            my_character: ctx.myCharacter?.id ?? null,
            visible_clues: ctx.visibleClueIds,
            facts: ctx.gmFacts,
            forbidden: ctx.gmForbidden,
            history: ctx.history,
            question,
          }),
          rawOutput,
        ],
      );
      await q.query('update public.games set ai_cost_estimate = ai_cost_estimate + $2 where id = $1', [input.gameId, cost]);
    });

    return { reply: replyToSave, remaining: Math.max(0, GM_LIMITS.perGame - total - 1), mode, model_id: modelId };
  } finally {
    await release();
  }
}

export async function getAiHistory(db: Db, input: { userId: string; gameId: string }): Promise<{ items: AiHistoryItem[]; remaining: number; suggestions: string[] }> {
  const game = await loadAskContext(db, input);
  const rows = await db.query<{ id: string; question: string; reply: unknown; created_at: Date | string }>(
    `select id, question, reply, created_at from public.ai_interactions
     where game_id = $1 and game_player_id = $2 order by created_at desc limit 30`,
    [input.gameId, game.game_player_id],
  );
  const counts = await db.query<{ c: number }>('select count(*)::int as c from public.ai_interactions where game_id = $1 and game_player_id = $2', [input.gameId, game.game_player_id]);
  const ctx = await buildGmContext(db, { gameId: input.gameId, playerId: game.game_player_id });
  return {
    items: rows
      .map((r) => ({ id: r.id, question: r.question, reply: parseJson<GmReply | null>(r.reply, null), created_at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at) }))
      .filter((r): r is AiHistoryItem => !!r.reply)
      .reverse(),
    remaining: Math.max(0, GM_LIMITS.perGame - (counts[0]?.c ?? 0)),
    suggestions: ctx.suggestions,
  };
}

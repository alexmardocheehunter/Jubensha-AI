import {
  GM_REFUSAL_INVENT,
  GM_REFUSAL_SECRET,
  GM_REFUSAL_SPOILER,
  GmReplySchema,
  type GmReply,
} from '@jubensha/shared';
import { normalizeText } from '@jubensha/story';
import type { GmContext } from './context';

export interface GuardResult {
  reply: GmReply;
  replaced: boolean;
  reason?: 'leak' | 'clue' | 'secret' | 'empty' | 'invalid';
}

function refusal(message: string, safety: GmReply['safety_status']): GmReply {
  return {
    message,
    message_type: 'refusal',
    visible_to: 'asker',
    referenced_clues: [],
    allowed_actions: ['none'],
    safety_status: safety,
  };
}

const ACCUSATION_PATTERN =
  /\b(coupable|voleur|voleuse|meurtrier|a pris|a vole|a cache|a vide|a detourne|est l auteur|est le coupable|est la coupable|est responsable|la solution|la verite|c est lui|c est elle|elle a pris|il a pris)\b/;

function containsPhrase(haystackNorm: string, phrase: string): boolean {
  const p = normalizeText(phrase);
  if (!p) return false;
  return ` ${haystackNorm} `.includes(` ${p} `);
}

function forbiddenIsLifted(phraseNorm: string, visibleNorm: string): boolean {
  if (!phraseNorm) return false;
  return visibleNorm.includes(phraseNorm);
}

/**
 * Extraits de 4 mots consécutifs utilisés pour repérer la recopie d'un secret.
 * Les extraits trop courts (ex. « a 22 h 40 ») sont ignorés : ils provoqueraient
 * des faux positifs sur des réponses anodines parlant d'heure ou de lieu.
 */
export const SECRET_SHINGLE_MIN_LENGTH = 16;

function shingles(text: string, size = 4): string[] {
  const words = normalizeText(text).split(' ').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i + size <= words.length; i++) {
    const sh = words.slice(i, i + size).join(' ');
    if (sh.length >= SECRET_SHINGLE_MIN_LENGTH) out.push(sh);
  }
  return out;
}

export function visibleClueIdSet(ctx: GmContext): Set<string> {
  return new Set(ctx.visibleClueIds);
}

/**
 * Contrôles après génération (section 17.3), dans l'ordre :
 * 1. schéma (fait par l'appelant via GmReplySchema ; ici on revalide par sécurité)
 * 2. indices cités inclus dans les indices visibles
 * 3. fuite (phrases interdites, nom du coupable + accusation, secrets des autres)
 * 4. longueur et ton (600 caractères max, visible_to forcé à asker)
 */
export function guardReply(raw: unknown, ctx: GmContext): GuardResult {
  const parsed = GmReplySchema.safeParse(raw);
  if (!parsed.success) {
    return { reply: refusal(ctx.fallbackLines[0] ?? GM_REFUSAL_INVENT, 'ok'), replaced: true, reason: 'invalid' };
  }
  const reply: GmReply = { ...parsed.data };
  const visibleNorm = normalizeText(ctx.visibleText);
  const norm = normalizeText(reply.message);

  // 2. Indices cités : uniquement des indices visibles par ce joueur.
  const visibleIds = visibleClueIdSet(ctx);
  const cited = Array.from(new Set(reply.referenced_clues));
  const badClue = cited.some((id) => !visibleIds.has(id));
  if (badClue) {
    return { reply: refusal(GM_REFUSAL_INVENT, 'refused_spoiler'), replaced: true, reason: 'clue' };
  }
  reply.referenced_clues = cited.slice(0, 5);

  // 3. Fuite.
  if (reply.message.trim().length === 0) {
    return { reply: refusal(ctx.fallbackLines[0] ?? GM_REFUSAL_INVENT, 'ok'), replaced: true, reason: 'empty' };
  }

  for (const forbidden of ctx.gmForbidden) {
    const fNorm = normalizeText(forbidden);
    if (!fNorm) continue;
    if (forbiddenIsLifted(fNorm, visibleNorm)) continue; // phrase déjà publiée dans un indice visible : levée
    if (containsPhrase(norm, forbidden)) {
      return { reply: refusal(GM_REFUSAL_SPOILER, 'refused_spoiler'), replaced: true, reason: 'leak' };
    }
  }

  if (!ctx.truthRevealed && ctx.culprit) {
    const culpritNames = [ctx.culprit.name, ctx.culprit.short_name, ctx.culprit.id].map(normalizeText).filter(Boolean);
    const mentionsCulprit = culpritNames.some((n) => containsPhrase(norm, n));
    // Un indice visible peut déjà nommer le coupable (ex. « Didier » dans l'alerte météo) :
    // on ne lève l'interdiction que si l'accusation elle-même n'est pas déjà publiée.
    const visibleAccuses = ACCUSATION_PATTERN.test(visibleNorm) && culpritNames.some((n) => containsPhrase(visibleNorm, n));
    if (mentionsCulprit && ACCUSATION_PATTERN.test(norm) && !visibleAccuses) {
      return { reply: refusal(GM_REFUSAL_SPOILER, 'refused_spoiler'), replaced: true, reason: 'leak' };
    }
    const forbids = ctx.storiesForbidden.map(normalizeText).filter(Boolean);
    // « coupable » + nom du coupable : déjà couvert ci-dessus.
    void forbids;
  }

  if (!ctx.truthRevealed) {
    for (const other of ctx.otherSecrets) {
      for (const sh of shingles(other.secret)) {
        if (visibleNorm.includes(sh)) continue;
        if (norm.includes(sh)) {
          return { reply: refusal(GM_REFUSAL_SECRET, 'refused_secret'), replaced: true, reason: 'secret' };
        }
      }
    }
  }

  // 4. Longueur, ton et champs contrôlés.
  reply.message = reply.message.replace(/\s+/g, ' ').trim();
  if (reply.message.length > 600) reply.message = `${reply.message.slice(0, 597).trimEnd()}…`;
  reply.visible_to = 'asker'; // jamais 'all' pour une réponse à une question
  if (reply.message_type === 'narration') reply.message_type = 'answer';
  const allowed = ['none', 'suggest_ask_player', 'suggest_reread_role'] as const;
  const actions = Array.from(new Set(reply.allowed_actions.filter((a): a is (typeof allowed)[number] => (allowed as readonly string[]).includes(a))));
  if (reply.safety_status !== 'ok') {
    reply.message_type = 'refusal';
    reply.allowed_actions = ['none'];
  } else {
    reply.allowed_actions = actions.length > 0 ? actions.slice(0, 2) : ['none'];
  }
  reply.referenced_clues = reply.referenced_clues.filter((id) => visibleIds.has(id));

  return { reply, replaced: false };
}

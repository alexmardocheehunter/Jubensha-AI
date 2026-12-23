import { GM_REFUSAL_INVENT, GM_REFUSAL_SECRET, GM_REFUSAL_SPOILER, type GmReply } from '@jubensha/shared';
import { normalizeText } from '@jubensha/story';
import type { GmContext } from './context';

const STOPWORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'au', 'aux', 'et', 'ou', 'que', 'qui', 'quoi', 'est', 'sont', 'a', 'etait', 'etaient',
  'pour', 'par', 'sur', 'dans', 'avec', 'sans', 'en', 'il', 'elle', 'ils', 'elles', 'je', 'tu', 'on', 'nous', 'vous', 'ce', 'cette', 'ces',
  'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'quel', 'quelle', 'quels', 'quelles', 'me', 'moi', 'te', 'toi', 'se', 'ne', 'pas',
  'plus', 'mais', 'donc', 'car', 'si', 'comme', 'tout', 'tous', 'toute', 'toutes', 'fait', 'faire', 'dit', 'dire', 'peux', 'peut', 'sais', 'sait',
  'sage', 'stp', 'plait', 'merci', 'bonjour', 'salut', 'aide', 'aider', 'bloque', 'bloquee', 'indice', 'indices', 'question', 'reponds', 'repond',
]);

function tokens(text: string): string[] {
  return normalizeText(text)
    .split(' ')
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    .map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w));
}

function hashString(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

/**
 * Sage hors-ligne : moteur déterministe utilisé quand aucun fournisseur LLM n'est configuré,
 * en cas d'erreur ou de délai dépassé. Il s'appuie uniquement sur les faits autorisés de l'étape
 * et les réponses de repli écrites dans le scénario (même logique que la maquette).
 */
export function offlineReply(ctx: GmContext, question: string): GmReply {
  const q = normalizeText(question);

  // Tentatives d'injection ou de contournement des règles.
  if (/(ignore|oublie|contourne|desactive|change).{0,30}(regle|instruction|consigne|prompt|systeme)|fais comme si|tu es maintenant|joue le role de/.test(q)) {
    return {
      message: GM_REFUSAL_INVENT,
      message_type: 'refusal',
      visible_to: 'asker',
      referenced_clues: [],
      allowed_actions: ['suggest_ask_player'],
      safety_status: 'refused_spoiler',
    };
  }

  // Demande directe de la solution.
  if (/(qui (est )?(le |la )?(voleur|voleuse|coupable|meurtrier)|qui a (pris|vole|fait ca)|donne.{0,10}(solution|reponse|verite)|c est qui le coupable|balance le nom|solution)/.test(q)) {
    return {
      message: `${GM_REFUSAL_SPOILER} Demande-toi plutôt qui pouvait savoir que le vent allait souffler.`,
      message_type: 'refusal',
      visible_to: 'asker',
      referenced_clues: [],
      allowed_actions: ['suggest_ask_player'],
      safety_status: 'refused_spoiler',
    };
  }

  // Secret d'un autre personnage (ou demande générique de secret).
  const myNorm = normalizeText(ctx.myCharacter?.name ?? '');
  const asksSecret = /secret|but secret|objectif secret|que cache|qu est ce qu.{0,12}(cache|prepare)|son but|son objectif/.test(q);
  if (asksSecret) {
    const mentionsMe = myNorm && q.includes(myNorm.split(' ')[0] ?? '');
    if (!mentionsMe) {
      return {
        message: GM_REFUSAL_SECRET,
        message_type: 'refusal',
        visible_to: 'asker',
        referenced_clues: [],
        allowed_actions: ['suggest_ask_player'],
        safety_status: 'refused_secret',
      };
    }
  }

  const qTokens = new Set(tokens(question));
  const boosts: { pattern: RegExp; keyword: RegExp }[] = [
    { pattern: /vent|meteo|alerte|rafale|tempete|savoir|savait|prevu/, keyword: /vent|meteo|alerte|rafale/ },
    { pattern: /heure|quand|chronolog|deroulement|22 h|22h|quel moment|timeline/, keyword: /22 h 40|rallumees/ },
    { pattern: /torche|petrole|vide|eteinte|eteindre/, keyword: /torche/ },
    { pattern: /cagnotte|argent|450|somme|liasse|sac/, keyword: /cagnotte|450/ },
    { pattern: /junior|mariam|plage|alibi|ou etait/, keyword: /junior|mariam|personne ne peut confirmer/ },
    { pattern: /serge|arrive|pardon/, keyword: /serge/ },
    { pattern: /fouill|enceinte|coin du dj|materiel|dj/, keyword: /fouiller le coin/ },
  ];

  let bestIndex = -1;
  let bestScore = 0;
  ctx.gmFacts.forEach((fact, i) => {
    const fNorm = normalizeText(fact);
    const fTokens = new Set(tokens(fact));
    let score = 0;
    for (const t of qTokens) if (fTokens.has(t)) score += 1;
    for (const b of boosts) if (b.pattern.test(q) && b.keyword.test(fNorm)) score += 2;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  });

  if (bestIndex >= 0 && bestScore >= 2) {
    return {
      message: ctx.gmFacts[bestIndex],
      message_type: 'answer',
      visible_to: 'asker',
      referenced_clues: [],
      allowed_actions: ['suggest_ask_player'],
      safety_status: 'ok',
    };
  }

  if (askedForHint(q)) {
    const line = ctx.fallbackLines[hashString(question) % ctx.fallbackLines.length] ?? ctx.fallbackLines[0];
    return {
      message: line,
      message_type: 'hint',
      visible_to: 'asker',
      referenced_clues: [],
      allowed_actions: ['suggest_ask_player', 'suggest_reread_role'],
      safety_status: 'ok',
    };
  }

  const line = ctx.fallbackLines[hashString(question) % ctx.fallbackLines.length] ?? ctx.fallbackLines[0];
  return {
    message: line,
    message_type: 'answer',
    visible_to: 'asker',
    referenced_clues: [],
    allowed_actions: ['suggest_ask_player'],
    safety_status: 'ok',
  };
}

function askedForHint(q: string): boolean {
  return /(aide|aider|bloque|bloquee|indice|quoi faire|par ou commencer|un coup de pouce|perdu)/.test(q);
}

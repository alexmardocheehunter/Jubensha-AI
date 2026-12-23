import { StorySchema, type Story, type Unlock } from './schema';

export interface StoryValidationResult {
  ok: boolean;
  errors: string[];
  story?: Story;
}

/** Normalise un texte pour les comparaisons (casse, accents, ponctuation, espaces). */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const v of values) {
    if (seen.has(v)) dup.add(v);
    seen.add(v);
  }
  return [...dup];
}

function collectUnlockRefs(
  unlock: Unlock,
  refs: { steps: string[]; events: string[]; hostActions: string[] },
): void {
  if ('step' in unlock) refs.steps.push(unlock.step);
  else if ('event' in unlock) refs.events.push(unlock.event);
  else if ('host_action' in unlock) refs.hostActions.push(unlock.host_action);
  else if ('any' in unlock) unlock.any.forEach((u) => collectUnlockRefs(u, refs));
  else if ('all' in unlock) unlock.all.forEach((u) => collectUnlockRefs(u, refs));
}

function isUnlockReachable(unlock: Unlock, refs: { steps: Set<string>; events: Set<string>; hostActions: Set<string> }): boolean {
  if ('step' in unlock) return refs.steps.has(unlock.step);
  if ('event' in unlock) return refs.events.has(unlock.event);
  if ('host_action' in unlock) return refs.hostActions.has(unlock.host_action);
  if ('after_min' in unlock) return true;
  if ('any' in unlock) return unlock.any.some((u) => isUnlockReachable(u, refs));
  if ('all' in unlock) return unlock.all.every((u) => isUnlockReachable(u, refs));
  return false;
}

/**
 * Valide un scénario : schéma Zod puis règles de cohérence de la section 18.3 de la spec.
 */
export function validateStory(input: unknown): StoryValidationResult {
  const parsed = StorySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.') || '(racine)'}: ${i.message}`),
    };
  }
  const story = parsed.data;
  const errors: string[] = [];

  // --- Identifiants uniques ---
  const charIds = story.characters.map((c) => c.id);
  const clueIds = story.clues.map((c) => c.id);
  const stepIds = story.steps.map((s) => s.id);
  const eventIds = story.events.map((e) => e.id);
  const titleIds = story.titles.map((t) => t.id);
  const actionIds = story.host_actions.map((a) => a.id);

  for (const [label, values] of [
    ['personnage', charIds],
    ['indice', clueIds],
    ['étape', stepIds],
    ['événement', eventIds],
    ['titre', titleIds],
    ['action hôte', actionIds],
  ] as const) {
    for (const d of duplicates(values)) errors.push(`Identifiant ${label} dupliqué : ${d}`);
  }

  const charSet = new Set(charIds);
  const clueSet = new Set(clueIds);
  const stepSet = new Set(stepIds);
  const eventSet = new Set(eventIds);
  const actionSet = new Set(actionIds);

  // --- Casting ---
  const castingSets: Record<number, Set<string>> = {};
  for (let n = story.players.min; n <= story.players.max; n++) {
    const list = story.casting[String(n)];
    if (!list) {
      errors.push(`casting[${n}] manquant`);
      continue;
    }
    if (list.length !== n) {
      errors.push(`casting[${n}] doit contenir exactement ${n} personnages (reçu ${list.length})`);
    }
    for (const id of list) {
      if (!charSet.has(id)) errors.push(`casting[${n}] référence un personnage inconnu : ${id}`);
    }
    for (const d of duplicates(list)) errors.push(`casting[${n}] contient deux fois ${d}`);
    castingSets[n] = new Set(list);
  }
  for (const key of Object.keys(story.casting)) {
    const n = Number(key);
    if (!Number.isInteger(n) || n < story.players.min || n > story.players.max) {
      errors.push(`casting[${key}] hors de la plage ${story.players.min}-${story.players.max}`);
    }
  }

  // --- Vérité / coupable ---
  if (!charSet.has(story.truth.culprit)) {
    errors.push(`truth.culprit inconnu : ${story.truth.culprit}`);
  } else if (!story.truth.culprit_npc) {
    for (let n = story.players.min; n <= story.players.max; n++) {
      const set = castingSets[n];
      if (set && !set.has(story.truth.culprit)) {
        errors.push(`truth.culprit (${story.truth.culprit}) absent de casting[${n}]`);
      }
    }
  }

  // --- Personnages : relations et indices de départ ---
  for (const c of story.characters) {
    for (const rel of Object.keys(c.relations)) {
      if (!charSet.has(rel)) errors.push(`personnage ${c.id} : relation vers un inconnu ${rel}`);
      if (rel === c.id) errors.push(`personnage ${c.id} : relation vers lui-même`);
    }
    for (const clueId of c.starting_clues) {
      if (!clueSet.has(clueId)) errors.push(`personnage ${c.id} : indice de départ inconnu ${clueId}`);
      const clue = story.clues.find((cl) => cl.id === clueId);
      if (clue && clue.scope !== 'public' && clue.scope.player !== c.id) {
        errors.push(`personnage ${c.id} : l'indice de départ ${clueId} n'est pas scopé pour lui`);
      }
    }
  }

  // --- Indices ---
  for (const clue of story.clues) {
    if (clue.scope !== 'public' && !charSet.has(clue.scope.player)) {
      errors.push(`indice ${clue.id} : scope.player inconnu ${clue.scope.player}`);
    }
    const refs = { steps: [] as string[], events: [] as string[], hostActions: [] as string[] };
    collectUnlockRefs(clue.unlock, refs);
    for (const s of refs.steps) if (!stepSet.has(s)) errors.push(`indice ${clue.id} : unlock.step inconnu ${s}`);
    for (const e of refs.events) if (!eventSet.has(e)) errors.push(`indice ${clue.id} : unlock.event inconnu ${e}`);
    for (const a of refs.hostActions)
      if (!actionSet.has(a)) errors.push(`indice ${clue.id} : unlock.host_action inconnu ${a}`);
  }

  // --- Étapes ---
  const lastStep = story.steps[story.steps.length - 1];
  if (!lastStep || lastStep.phase !== 'reveal') {
    errors.push('La dernière étape doit être de phase reveal');
  }
  const revealSteps = story.steps.filter((s) => s.phase === 'reveal');
  if (revealSteps.length === 0) errors.push('Au moins une étape reveal est requise');
  for (const s of revealSteps) {
    if (!s.sequence || s.sequence.length === 0) errors.push(`Étape reveal ${s.id} : sequence vide`);
  }
  const investigationSteps = story.steps.filter((s) => s.phase === 'investigation');
  if (investigationSteps.length === 0) errors.push('Au moins une étape investigation est requise');
  for (const s of story.steps) {
    if (s.phase === 'voting' && !s.vote) errors.push(`Étape voting ${s.id} : bloc vote manquant`);
    if (s.phase === 'investigation' && s.exit.timer && !s.duration_min) {
      errors.push(`Étape investigation ${s.id} : sortie timer sans duration_min`);
    }
    for (const e of s.events) if (!eventSet.has(e)) errors.push(`Étape ${s.id} : événement inconnu ${e}`);
    if (s.phase === 'discovery' && !s.exit.all_players_read_role) {
      errors.push(`Étape discovery ${s.id} : la sortie doit être all_players_read_role`);
    }
  }
  for (const e of story.events) {
    if (!investigationSteps.some((s) => s.events.includes(e.id))) {
      errors.push(`Événement ${e.id} : référencé par aucune étape investigation`);
    }
  }

  // --- Accessibilité des indices pour chaque nombre de joueurs ---
  const refsSets = { steps: stepSet, events: eventSet, hostActions: actionSet };
  for (let n = story.players.min; n <= story.players.max; n++) {
    const cast = castingSets[n];
    if (!cast) continue;
    const accessible = story.clues.filter((clue) => {
      const scopeOk = clue.scope === 'public' || cast.has(clue.scope.player);
      return scopeOk && isUnlockReachable(clue.unlock, refsSets);
    });
    if (accessible.length === 0) {
      errors.push(`Aucun indice accessible pour ${n} joueurs (graphe des déblocages)`);
    }
  }

  // --- Aucune phrase de la vérité dans un champ public ---
  const truthSentences = [
    ...splitSentences(story.truth.explanation),
    ...story.truth.timeline.map((t) => t.text),
  ]
    .map(normalizeText)
    .filter((s) => s.length >= 25);

  const publicTexts: { where: string; text: string }[] = [
    { where: 'summary', text: story.summary },
    ...story.characters.map((c) => ({ where: `personnage ${c.id} (public)`, text: c.public })),
    ...story.clues
      .filter((c) => c.scope === 'public')
      .map((c) => ({ where: `indice public ${c.id}`, text: `${c.title}. ${c.body}` })),
    ...story.steps
      .filter((s) => s.mission)
      .map((s) => ({ where: `mission de l'étape ${s.id}`, text: s.mission as string })),
  ];
  for (const pub of publicTexts) {
    const pubNorm = ` ${normalizeText(pub.text)} `;
    for (const sentence of truthSentences) {
      if (pubNorm.includes(` ${sentence} `) || pubNorm.includes(sentence)) {
        errors.push(`Fuite de la vérité dans ${pub.where} : « ${sentence.slice(0, 60)}… »`);
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, errors: [], story };
}

export function assertValidStory(input: unknown): Story {
  const res = validateStory(input);
  if (!res.ok || !res.story) {
    throw new Error(`Scénario invalide :\n- ${res.errors.join('\n- ')}`);
  }
  return res.story;
}

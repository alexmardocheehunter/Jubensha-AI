import { z } from 'zod';

/** Sortie structurée du maître du jeu IA (section 17.2 de la spec). */
export const GmReplySchema = z.object({
  message: z.string().max(600),
  message_type: z.enum(['answer', 'narration', 'refusal', 'hint']),
  visible_to: z.enum(['asker', 'all']),
  referenced_clues: z.array(z.string()).max(5),
  allowed_actions: z
    .array(z.enum(['none', 'suggest_ask_player', 'suggest_reread_role']))
    .max(2),
  safety_status: z.enum(['ok', 'refused_spoiler', 'refused_secret', 'off_topic']),
});

export type GmReply = z.infer<typeof GmReplySchema>;

export const GM_REFUSAL_SPOILER =
  "La solution se dévoile au verdict. Je peux t'aider sur les faits, les indices ou ton rôle.";

export const GM_REFUSAL_SECRET =
  "Ce secret ne t'appartient pas. Pose la question à la personne, autour du feu : c'est là que ça devient drôle.";

export const GM_REFUSAL_INVENT =
  "Je n'invente rien : je m'appuie seulement sur ce qui est écrit et sur les indices déjà trouvés.";

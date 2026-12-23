import { z } from 'zod';

export const PseudoSchema = z
  .string()
  .trim()
  .min(2, 'Le prénom doit contenir au moins 2 caractères.')
  .max(20, 'Le prénom doit contenir au plus 20 caractères.')
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} '\-]*$/u, 'Prénom invalide (lettres, chiffres, espaces, tirets).');

export const RoomCodeSchema = z
  .string()
  .trim()
  .min(4)
  .max(8)
  .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ''))
  .pipe(z.string().regex(/^[A-Z0-9]{6}$/, 'Code de salle invalide.'));

export const CreateGameBody = z.object({
  story_slug: z.string().min(1).max(80),
  pseudo: PseudoSchema,
});

export const JoinGameBody = z.object({
  code: RoomCodeSchema,
  pseudo: PseudoSchema,
});

export const RejoinBody = z.object({
  pseudo: PseudoSchema,
  rejoin_code: z.string().trim().regex(/^\d{4}$/, 'Le code de reprise contient 4 chiffres.'),
});

export const StartGameBody = z.object({
  game_id: z.string().uuid(),
  revision: z.number().int().nonnegative(),
});

export const ActionBody = z.object({
  type: z.enum([
    'pause',
    'resume',
    'open_vote',
    'close_vote',
    'next_step',
    'host_action',
    'mark_role_read',
    'tick',
    'cancel',
    'kick_player',
    'reset_player_access',
  ]),
  payload: z.record(z.string(), z.unknown()).optional().default({}),
  revision: z.number().int().nonnegative(),
  client_action_id: z.string().uuid(),
});

export type ActionType = z.infer<typeof ActionBody>['type'];

export const VoteBody = z.object({
  accused_character_id: z.string().min(1).max(80),
  round: z.number().int().positive().default(1),
  client_action_id: z.string().uuid().optional(),
});

export const AskGmBody = z.object({
  question: z.string().trim().min(2, 'Écris une vraie question.').max(280, 'Question trop longue (280 caractères max).'),
});

export const RevealBody = z.object({
  revision: z.number().int().nonnegative(),
  client_action_id: z.string().uuid().optional(),
});

export const PublishStoryBody = z.object({
  content: z.unknown(),
});

export const UuidSchema = z.string().uuid();

export const ClientActionIdSchema = z.string().uuid();

export const StorySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{2,60}$/, 'Slug invalide.');

import { z } from 'zod';

export type Unlock =
  | { step: string }
  | { after_min: number }
  | { host_action: string }
  | { event: string }
  | { any: Unlock[] }
  | { all: Unlock[] };

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Couleur hexadécimale attendue (#rrggbb)');

export const UnlockSchema: z.ZodType<Unlock> = z.lazy(() =>
  z.union([
    z.object({ step: z.string().min(1) }).strict(),
    z.object({ after_min: z.number().min(0) }).strict(),
    z.object({ host_action: z.string().min(1) }).strict(),
    z.object({ event: z.string().min(1) }).strict(),
    z.object({ any: z.array(UnlockSchema).min(1) }).strict(),
    z.object({ all: z.array(UnlockSchema).min(1) }).strict(),
  ]),
);

export const CharacterArtSchema = z
  .object({
    skin: HexColor,
    hair: z.enum(['puff', 'fade', 'wrap', 'braids', 'locks', 'short']),
    top: HexColor,
    bg: HexColor,
    lamp: z.boolean().optional(),
  })
  .strict();

export const CharacterSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/, 'id de personnage en minuscules'),
    name: z.string().min(2),
    short_name: z.string().min(1),
    role: z.string().min(2),
    public: z.string().min(10),
    secret: z.string().min(10),
    objective: z.string().min(5).nullable().default(null),
    relations: z.record(z.string(), z.string()).default({}),
    starting_clues: z.array(z.string()).default([]),
    allow_duplicate: z.boolean().default(false),
    art: CharacterArtSchema.nullable().default(null),
  })
  .strict();

export const ClueScopeSchema = z.union([
  z.literal('public'),
  z.object({ player: z.string().min(1) }).strict(),
]);

export const ClueSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    title: z.string().min(2),
    body: z.string().min(5),
    scope: ClueScopeSchema,
    unlock: UnlockSchema,
  })
  .strict();

export const StepExitSchema = z
  .object({
    all_players_read_role: z.boolean().optional(),
    timer: z.boolean().optional(),
    all_voted: z.boolean().optional(),
    host_next: z.boolean().optional(),
    host_reveal: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some(Boolean), {
    message: 'exit doit déclarer au moins une condition de sortie',
  });

export const StepVoteSchema = z
  .object({
    options: z.literal('characters'),
    reveal_votes: z.enum(['after_close', 'never']).default('after_close'),
  })
  .strict();

export const GmNotesSchema = z
  .object({
    facts: z.array(z.string()).default([]),
    forbidden: z.array(z.string()).default([]),
  })
  .strict();

export const RevealKindSchema = z.enum(['culprit', 'timeline', 'secrets']);

export const StepSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    phase: z.enum(['discovery', 'investigation', 'voting', 'reveal']),
    label: z.string().min(2),
    mission: z.string().nullable().default(null),
    duration_min: z.number().positive().max(180).nullable().default(null),
    exit: StepExitSchema,
    events: z.array(z.string()).default([]),
    vote: StepVoteSchema.nullable().default(null),
    gm_notes: GmNotesSchema.nullable().default(null),
    sequence: z.array(RevealKindSchema).default([]),
  })
  .strict();

export const EventSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    at_min: z.number().min(0).default(0),
    text: z.string().min(5),
    ai_flavor: z.boolean().default(false),
  })
  .strict();

export const TimelineEntrySchema = z
  .object({
    at: z.string().min(1),
    text: z.string().min(3),
  })
  .strict();

export const TruthSchema = z
  .object({
    culprit: z.string().min(1),
    culprit_npc: z.boolean().default(false),
    explanation: z.string().min(20),
    timeline: z.array(TimelineEntrySchema).min(1),
  })
  .strict();

export const HostActionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    label: z.string().min(2),
    description: z.string().default(''),
  })
  .strict();

export const TitleRuleSchema = z.enum(['first_correct_vote', 'most_accused_innocent', 'culprit_player']);

export const TitleSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    label: z.string().min(2),
    rule: TitleRuleSchema,
  })
  .strict();

export const StorySchema = z
  .object({
    schema_version: z.literal(1),
    slug: z.string().regex(/^[a-z0-9-]{2,60}$/),
    title: z.string().min(2),
    summary: z.string().min(20),
    location: z.string().default(''),
    duration_min: z.number().int().positive().max(180),
    players: z
      .object({
        min: z.number().int().min(4).max(8),
        max: z.number().int().min(4).max(8),
      })
      .strict()
      .refine((p) => p.max >= p.min, { message: 'players.max doit être ≥ players.min' }),
    difficulty: z.number().int().min(1).max(3),
    access: z.enum(['free', 'paid']).default('free'),
    casting: z.record(z.string(), z.array(z.string())),
    characters: z.array(CharacterSchema).min(4),
    clues: z.array(ClueSchema).min(1),
    steps: z.array(StepSchema).min(3),
    events: z.array(EventSchema).default([]),
    host_actions: z.array(HostActionSchema).default([]),
    gm_suggestions: z.array(z.string().min(3).max(120)).default([]),
    gm_fallback: z.array(z.string().min(5).max(300)).min(1),
    titles: z.array(TitleSchema).default([]),
    truth: TruthSchema,
  })
  .strict();

export type CharacterArt = z.infer<typeof CharacterArtSchema>;
export type Character = z.infer<typeof CharacterSchema>;
export type Clue = z.infer<typeof ClueSchema>;
export type Step = z.infer<typeof StepSchema>;
export type StoryEvent = z.infer<typeof EventSchema>;
export type StepExit = z.infer<typeof StepExitSchema>;
export type GmNotes = z.infer<typeof GmNotesSchema>;
export type Truth = z.infer<typeof TruthSchema>;
export type HostAction = z.infer<typeof HostActionSchema>;
export type TitleRule = z.infer<typeof TitleRuleSchema>;
export type TitleDef = z.infer<typeof TitleSchema>;
export type Story = z.infer<typeof StorySchema>;

export type ClueScope = 'public' | { player: string };

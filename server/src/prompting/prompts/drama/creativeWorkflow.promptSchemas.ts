/**
 * Phase 2.2 creative-workflow structured schemas.
 * Each schema rejects wrong artifactType and missing critical fields.
 */

import { z } from "zod";

const nonEmpty = z.string().trim().min(1);

export const creativeProjectIntentSchema = z.object({
  artifactType: z.literal("ProjectIntent"),
  idea: nonEmpty,
  audience: nonEmpty,
  tone: nonEmpty,
  constraints: z.array(nonEmpty).min(1).max(12),
  targetEpisodes: z.number().int().min(1).max(100),
});

export const creativeStoryKernelCandidateSchema = z.object({
  id: nonEmpty,
  title: nonEmpty,
  engine: nonEmpty,
  protagonistWant: nonEmpty,
  opposition: nonEmpty,
  method: nonEmpty,
  cost: nonEmpty,
  relationshipHeat: nonEmpty,
  endingDirection: nonEmpty,
});

export const creativeStoryKernelCandidatesSchema = z.object({
  artifactType: z.literal("StoryKernelCandidates"),
  candidates: z.array(creativeStoryKernelCandidateSchema).min(2).max(5),
});

export const creativeCharacterSchema = z.object({
  key: nonEmpty,
  name: nonEmpty,
  role: nonEmpty,
  surfaceGoal: nonEmpty,
  deepNeed: nonEmpty,
  fear: nonEmpty,
  secret: nonEmpty,
  method: nonEmpty,
  bottomLine: nonEmpty,
  voice: nonEmpty,
  visual: nonEmpty,
});

export const creativeRelationshipSchema = z.object({
  from: nonEmpty,
  to: nonEmpty,
  surfaceRelation: nonEmpty,
  hiddenRelation: nonEmpty,
  powerBalance: z.number(),
  trustLevel: z.number(),
  knowledgeAsymmetry: nonEmpty,
  currentPhase: nonEmpty,
  secret: nonEmpty,
  tensionSource: nonEmpty,
  validFromEpisode: z.number().int().min(1),
});

export const creativeCharacterGraphSchema = z.object({
  artifactType: z.literal("CharacterRelationshipGraph"),
  characters: z.array(creativeCharacterSchema).min(2).max(12),
  relationships: z.array(creativeRelationshipSchema).min(1).max(24),
});

export const creativeEpisodeMapEpisodeSchema = z.object({
  order: z.number().int().min(1),
  title: nonEmpty,
  entryState: nonEmpty,
  objective: nonEmpty,
  obstacle: nonEmpty,
  turn: nonEmpty,
  relationshipChange: nonEmpty,
  promiseActions: z.array(z.object({
    promiseKey: nonEmpty,
    action: nonEmpty,
  })).min(1),
  irreversibleChange: nonEmpty,
  endingHook: nonEmpty,
  visualSetPiece: nonEmpty,
});

export const creativeEpisodeMapSchema = z.object({
  artifactType: z.literal("EpisodeMap"),
  episodeCount: z.number().int().min(1).max(20),
  episodes: z.array(creativeEpisodeMapEpisodeSchema).min(1).max(20),
  promises: z.array(z.object({
    promiseKey: nonEmpty,
    type: nonEmpty,
    setupText: nonEmpty,
    expectedPayoff: nonEmpty,
    dueWindowStart: z.number().int().min(1),
    dueWindowEnd: z.number().int().min(1),
  })).min(1),
  worldEntities: z.array(z.object({
    key: nonEmpty,
    kind: nonEmpty,
    label: nonEmpty,
  })).min(1),
});

export const creativeEpisodeContractSchema = z.object({
  artifactType: z.literal("EpisodeContract"),
  episodeOrder: z.number().int().min(1),
  entryState: nonEmpty,
  episodeObjective: nonEmpty,
  primaryConflict: nonEmpty,
  requiredEvents: z.array(nonEmpty).min(1),
  forbiddenEvents: z.array(nonEmpty).min(1),
  relationshipShift: nonEmpty,
  informationChange: nonEmpty,
  promiseActions: z.array(z.object({
    promiseKey: nonEmpty,
    action: nonEmpty,
  })).min(1),
  visualSetPiece: nonEmpty,
  endingChange: nonEmpty,
  endingHookFunction: nonEmpty,
  continuityConstraints: z.array(nonEmpty).min(1),
  targetDurationSec: z.number().int().min(30).max(600),
});

export const creativeScenePlanSchema = z.object({
  artifactType: z.literal("ScenePlan"),
  episodeOrder: z.number().int().min(1),
  scenes: z.array(z.object({
    order: z.number().int().min(1),
    location: nonEmpty,
    timeOfDay: nonEmpty,
    characterRefs: z.array(nonEmpty).min(1),
    objective: nonEmpty,
    obstacle: nonEmpty,
    visibleAction: nonEmpty,
    turn: nonEmpty,
    outState: nonEmpty,
  })).min(2).max(12),
});

export const creativeEpisodeScriptSchema = z.object({
  artifactType: z.literal("EpisodeScript"),
  episodeOrder: z.number().int().min(1),
  title: nonEmpty,
  scenes: z.array(z.object({
    order: z.number().int().min(1),
    heading: nonEmpty,
    action: nonEmpty,
    dialogue: z.array(z.object({
      character: nonEmpty,
      line: nonEmpty,
    })).min(1),
    visualAnchor: nonEmpty,
  })).min(2).max(12),
});

export const creativeFeedbackSchema = z.object({
  artifactType: z.literal("CreativeFeedback"),
  episodeOrder: z.number().int().min(1),
  items: z.array(z.object({
    goal: nonEmpty,
    evidence: nonEmpty,
    severity: nonEmpty,
    recommendation: nonEmpty,
  })).min(1),
  overall: nonEmpty,
});

export const creativeStateDeltaSchema = z.object({
  artifactType: z.literal("StateDelta"),
  episodeOrder: z.number().int().min(1),
  entries: z.array(z.object({
    category: nonEmpty,
    subjectType: nonEmpty,
    subjectId: nonEmpty,
    key: nonEmpty,
    value: z.record(z.string(), z.unknown()),
  })).min(1),
  promiseUpdates: z.array(z.object({
    promiseKey: nonEmpty,
    status: nonEmpty,
    setupEpisode: z.number().int().min(1).optional(),
  })).default([]),
});

export type CreativeProjectIntent = z.infer<typeof creativeProjectIntentSchema>;
export type CreativeStoryKernelCandidates = z.infer<typeof creativeStoryKernelCandidatesSchema>;
export type CreativeCharacterGraph = z.infer<typeof creativeCharacterGraphSchema>;
export type CreativeEpisodeMap = z.infer<typeof creativeEpisodeMapSchema>;
export type CreativeEpisodeContract = z.infer<typeof creativeEpisodeContractSchema>;
export type CreativeScenePlan = z.infer<typeof creativeScenePlanSchema>;
export type CreativeEpisodeScript = z.infer<typeof creativeEpisodeScriptSchema>;
export type CreativeFeedback = z.infer<typeof creativeFeedbackSchema>;
export type CreativeStateDelta = z.infer<typeof creativeStateDeltaSchema>;

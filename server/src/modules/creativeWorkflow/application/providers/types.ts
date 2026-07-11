/**
 * Creative workflow generation provider contract (Phase 2.2 / R1).
 * External model output remains candidate-layer only; callers never auto-accept.
 */

import type { CreativePromptContextBundle } from "./assembleCreativePromptContext";

export interface CreativeGenerationInput {
  stepKey: string;
  projectId: string;
  idea: string;
  acceptedStoryTitle?: string | null;
  episodeOrder?: number;
  taskId?: string;
  /** Controlled upstream artifact snapshots assembled before provider call. */
  promptContext?: CreativePromptContextBundle | null;
}

export interface CreativeGenerationOutput {
  content: Record<string, unknown>;
  contentText?: string;
  promptAssetKey: string;
  promptVersion: string;
  modelRoute: string;
  tokenPrompt: number;
  tokenCompletion: number;
}

export type CreativeProviderKind = "prompt_registry" | "deterministic";

export interface CreativeGenerationProvider {
  readonly kind: CreativeProviderKind;
  generate(input: CreativeGenerationInput): Promise<CreativeGenerationOutput>;
}

/** Steps that must never call an LLM (pure local post-processing). */
export const LOCAL_ONLY_CREATIVE_STEPS = new Set<string>([
  "export.build",
  "episode.commit_state",
]);

/** Generation steps that go through a CreativeGenerationProvider (candidate-only). */
export const AI_GENERATION_STEP_KEYS = [
  "intake.normalize",
  "story.generate_candidates",
  "characters.generate",
  "series.generate_episode_map",
  "episode.build_contract",
  "episode.plan_scenes",
  "episode.draft_script",
  "episode.feedback",
  "episode.extract_state_delta",
] as const;

export type AiGenerationStepKey = (typeof AI_GENERATION_STEP_KEYS)[number];

export function isAiGenerationStepKey(stepKey: string): stepKey is AiGenerationStepKey {
  return (AI_GENERATION_STEP_KEYS as readonly string[]).includes(stepKey);
}

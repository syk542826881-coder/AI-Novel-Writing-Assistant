/**
 * Drama family PromptAsset loader entries for the central registry.
 *
 * Ownership: short-drama pipeline assets + creative vertical-slice assets
 * under `prompts/drama/`. The public API remains `server/src/prompting/registry.ts`;
 * this module only supplies ordered loader entries for that facade to expand.
 *
 * Do not import this file from product services — resolve prompts via registry.
 */

import type { PromptAsset } from "../core/promptTypes";

type UnknownPromptAsset = PromptAsset<unknown, unknown, unknown>;
type PromptAssetLoader = () => UnknownPromptAsset;

/** Registry-owned loader entry shape (compatible with registry.ts). */
export interface DramaPromptAssetLoaderEntry {
  key: string;
  load: PromptAssetLoader;
}

/**
 * Declared drama family keys (pipeline + creative). Used by governance tests
 * to assert no silent key loss when the family module is edited.
 */
export const DRAMA_PROMPT_ASSET_KEYS = [
  "drama.source.original_bundle@v1",
  "drama.source.text_bundle@v1",
  "drama.track.recommendation@v1",
  "drama.source.supplement@v1",
  "drama.strategy@v1",
  "drama.episodeOutline@v1",
  "drama.episode.script@v1",
  "drama.episode.quality@v1",
  "drama.episode.compliance@v1",
  "drama.episode.repair@v1",
  "drama.storyboard@v1",
  "drama.video.prompt@v1",
  "drama.creative.intake.normalize@v1",
  "drama.creative.story.generate_candidates@v1",
  "drama.creative.characters.generate@v1",
  "drama.creative.series.generate_episode_map@v1",
  "drama.creative.episode.build_contract@v1",
  "drama.creative.episode.plan_scenes@v1",
  "drama.creative.episode.draft_script@v1",
  "drama.creative.episode.feedback@v1",
  "drama.creative.episode.extract_state_delta@v1",
] as const;

export const dramaPromptAssetLoaderEntries: DramaPromptAssetLoaderEntry[] = [
  {
    key: "drama.source.original_bundle@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaOriginalSourcePrompt as UnknownPromptAsset,
  },
  {
    key: "drama.source.text_bundle@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaTextImportSourcePrompt as UnknownPromptAsset,
  },
  {
    key: "drama.track.recommendation@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaTrackRecommendationPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.source.supplement@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaSourceSupplementPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.strategy@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaStrategyPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.episodeOutline@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaEpisodeOutlinePrompt as UnknownPromptAsset,
  },
  {
    key: "drama.episode.script@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaScriptPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.episode.quality@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaQualityPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.episode.compliance@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaCompliancePrompt as UnknownPromptAsset,
  },
  {
    key: "drama.episode.repair@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaRepairPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.storyboard@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaStoryboardPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.video.prompt@v1",
    load: () => require("../prompts/drama/drama.prompts").dramaVideoPromptPrompt as UnknownPromptAsset,
  },
  // Phase 2.2 creative vertical-slice assets (Prompt Registry AI-first path)
  {
    key: "drama.creative.intake.normalize@v1",
    load: () => require("../prompts/drama/creativeWorkflow.prompts").creativeIntakeNormalizePrompt as UnknownPromptAsset,
  },
  {
    key: "drama.creative.story.generate_candidates@v1",
    load: () => require("../prompts/drama/creativeWorkflow.prompts").creativeStoryCandidatesPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.creative.characters.generate@v1",
    load: () => require("../prompts/drama/creativeWorkflow.prompts").creativeCharactersGeneratePrompt as UnknownPromptAsset,
  },
  {
    key: "drama.creative.series.generate_episode_map@v1",
    load: () => require("../prompts/drama/creativeWorkflow.prompts").creativeSeriesEpisodeMapPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.creative.episode.build_contract@v1",
    load: () => require("../prompts/drama/creativeWorkflow.prompts").creativeEpisodeContractPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.creative.episode.plan_scenes@v1",
    load: () => require("../prompts/drama/creativeWorkflow.prompts").creativeEpisodePlanScenesPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.creative.episode.draft_script@v1",
    load: () => require("../prompts/drama/creativeWorkflow.prompts").creativeEpisodeDraftScriptPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.creative.episode.feedback@v1",
    load: () => require("../prompts/drama/creativeWorkflow.prompts").creativeEpisodeFeedbackPrompt as UnknownPromptAsset,
  },
  {
    key: "drama.creative.episode.extract_state_delta@v1",
    load: () => require("../prompts/drama/creativeWorkflow.prompts").creativeEpisodeExtractStateDeltaPrompt as UnknownPromptAsset,
  },
];

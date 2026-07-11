/**
 * Phase 2.2 creative-workflow PromptAssets (vertical slice generation only).
 * Registered in server/src/prompting/registry.ts; run via runStructuredPrompt.
 * PromptInput includes controlled upstreamContext assembled by creative workflow.
 */

import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { PromptAsset } from "../../core/promptTypes";
import {
  creativeCharacterGraphSchema,
  creativeEpisodeContractSchema,
  creativeEpisodeMapSchema,
  creativeEpisodeScriptSchema,
  creativeFeedbackSchema,
  creativeProjectIntentSchema,
  creativeScenePlanSchema,
  creativeStateDeltaSchema,
  creativeStoryKernelCandidatesSchema,
  type CreativeCharacterGraph,
  type CreativeEpisodeContract,
  type CreativeEpisodeMap,
  type CreativeEpisodeScript,
  type CreativeFeedback,
  type CreativeProjectIntent,
  type CreativeScenePlan,
  type CreativeStateDelta,
  type CreativeStoryKernelCandidates,
} from "./creativeWorkflow.promptSchemas";

/** Controlled upstream artifact snapshot (mirrors assembler output). */
export interface CreativeWorkflowUpstreamSnapshot {
  versionId: string;
  artifactType: string;
  stableKey: string;
  version: number;
  status: string;
  content: Record<string, unknown>;
}

export interface CreativeWorkflowPromptInput {
  idea: string;
  projectId: string;
  episodeOrder?: number;
  acceptedStoryTitle?: string | null;
  /** Ordered controlled upstream snapshots for this step. */
  upstreamContext?: CreativeWorkflowUpstreamSnapshot[];
}

const shortDramaSystem = [
  "你是竖屏付费短剧创作引擎的结构化规划/编剧助手，服务完全新手用户。",
  "只输出符合给定 schema 的 JSON，不要 Markdown，不要解释。",
  "输出是候选层：不得声称已确认、已锁定或已写入正式事实。",
  "内容要快节奏、关系驱动、可拍、适合三集纵向切片验证。",
  "必须消费【上游制品上下文】中的内容；不得忽略上游事实另起炉灶。",
  "禁止低俗、违法教学或平台高风险内容。",
].join("\n");

function clipJson(value: unknown, max = 5500): string {
  const body = JSON.stringify(value);
  return body.length > max ? `${body.slice(0, max)}…[truncated]` : body;
}

function formatUpstream(
  input: CreativeWorkflowPromptInput,
  artifactTypes?: string[],
): string {
  const list = (input.upstreamContext ?? []).filter((u) =>
    !artifactTypes || artifactTypes.includes(u.artifactType),
  );
  if (list.length === 0) {
    return "【上游制品上下文】\n（无）";
  }
  const blocks = list.map((u) => [
    `### ${u.artifactType}`,
    `- stableKey: ${u.stableKey}`,
    `- version: ${u.version}`,
    `- status: ${u.status}`,
    `- versionId: ${u.versionId}`,
    `- content: ${clipJson(u.content)}`,
  ].join("\n"));
  return ["【上游制品上下文】", ...blocks].join("\n\n");
}

function humanBase(input: CreativeWorkflowPromptInput, extra: string[], upstreamTypes?: string[]): string {
  return [
    `【项目想法】${input.idea}`,
    `【项目ID】${input.projectId}`,
    input.acceptedStoryTitle ? `【已选故事方向】${input.acceptedStoryTitle}` : null,
    input.episodeOrder != null ? `【目标集数序号】${input.episodeOrder}` : null,
    "",
    formatUpstream(input, upstreamTypes),
    "",
    ...extra,
  ].filter((line): line is string => line != null).join("\n");
}

export const creativeIntakeNormalizePrompt: PromptAsset<
  CreativeWorkflowPromptInput,
  CreativeProjectIntent
> = {
  id: "drama.creative.intake.normalize",
  version: "v1",
  taskType: "planner",
  mode: "structured",
  language: "zh",
  contextPolicy: { maxTokensBudget: 4000 },
  outputSchema: creativeProjectIntentSchema,
  repairPolicy: { maxAttempts: 2 },
  render: (input) => [
    new SystemMessage(shortDramaSystem),
    new HumanMessage(humanBase(input, [
      "请整理为 ProjectIntent：明确受众、调性、约束与目标集数（默认 3）。",
      "artifactType 必须是 ProjectIntent。",
    ])),
  ],
};

export const creativeStoryCandidatesPrompt: PromptAsset<
  CreativeWorkflowPromptInput,
  CreativeStoryKernelCandidates
> = {
  id: "drama.creative.story.generate_candidates",
  version: "v1",
  taskType: "planner",
  mode: "structured",
  language: "zh",
  contextPolicy: { maxTokensBudget: 5000 },
  outputSchema: creativeStoryKernelCandidatesSchema,
  repairPolicy: { maxAttempts: 2 },
  render: (input) => [
    new SystemMessage(shortDramaSystem),
    new HumanMessage(humanBase(input, [
      "请基于项目想法与（若有）ProjectIntent 生成 2-3 个 StoryKernel 候选方向。",
      "每个候选包含 id、title、engine、protagonistWant、opposition、method、cost、relationshipHeat、endingDirection。",
      "artifactType 必须是 StoryKernelCandidates。",
    ], ["ProjectIntent"])),
  ],
};

export const creativeCharactersGeneratePrompt: PromptAsset<
  CreativeWorkflowPromptInput,
  CreativeCharacterGraph
> = {
  id: "drama.creative.characters.generate",
  version: "v1",
  taskType: "planner",
  mode: "structured",
  language: "zh",
  contextPolicy: { maxTokensBudget: 6000 },
  outputSchema: creativeCharacterGraphSchema,
  repairPolicy: { maxAttempts: 2 },
  render: (input) => [
    new SystemMessage(shortDramaSystem),
    new HumanMessage(humanBase(input, [
      "必须消费已接受的 StoryKernel（见上游上下文），据此生成 CharacterRelationshipGraph。",
      "至少主角、对手、盟友，以及关系边（surface/hidden、权力与信任、信息差与张力）。",
      "artifactType 必须是 CharacterRelationshipGraph。",
    ], ["StoryKernel"])),
  ],
};

export const creativeSeriesEpisodeMapPrompt: PromptAsset<
  CreativeWorkflowPromptInput,
  CreativeEpisodeMap
> = {
  id: "drama.creative.series.generate_episode_map",
  version: "v1",
  taskType: "planner",
  mode: "structured",
  language: "zh",
  contextPolicy: { maxTokensBudget: 7000 },
  outputSchema: creativeEpisodeMapSchema,
  repairPolicy: { maxAttempts: 2 },
  render: (input) => [
    new SystemMessage(shortDramaSystem),
    new HumanMessage(humanBase(input, [
      "必须消费已接受的 StoryKernel 与 CharacterRelationshipGraph（见上游上下文）。",
      "生成三集 EpisodeMap，含每集目标/障碍/反转/关系变化/伏笔动作与结尾钩子。",
      "同时给出 promises 与 worldEntities。",
      "artifactType 必须是 EpisodeMap。",
    ], ["StoryKernel", "CharacterRelationshipGraph"])),
  ],
};

export const creativeEpisodeContractPrompt: PromptAsset<
  CreativeWorkflowPromptInput,
  CreativeEpisodeContract
> = {
  id: "drama.creative.episode.build_contract",
  version: "v1",
  taskType: "planner",
  mode: "structured",
  language: "zh",
  contextPolicy: { maxTokensBudget: 5000 },
  outputSchema: creativeEpisodeContractSchema,
  repairPolicy: { maxAttempts: 2 },
  render: (input) => [
    new SystemMessage(shortDramaSystem),
    new HumanMessage(humanBase(input, [
      "必须消费已接受的 EpisodeMap（见上游上下文），为第1集生成 EpisodeContract。",
      "对齐地图中第1集的目标、钩子与伏笔动作。",
      "artifactType 必须是 EpisodeContract。",
    ], ["EpisodeMap"])),
  ],
};

export const creativeEpisodePlanScenesPrompt: PromptAsset<
  CreativeWorkflowPromptInput,
  CreativeScenePlan
> = {
  id: "drama.creative.episode.plan_scenes",
  version: "v1",
  taskType: "planner",
  mode: "structured",
  language: "zh",
  contextPolicy: { maxTokensBudget: 5000 },
  outputSchema: creativeScenePlanSchema,
  repairPolicy: { maxAttempts: 2 },
  render: (input) => [
    new SystemMessage(shortDramaSystem),
    new HumanMessage(humanBase(input, [
      "必须消费 EpisodeContract（见上游上下文）生成 ScenePlan。",
      "2-6 场，每场有地点、目标、障碍、可见动作与状态出口，覆盖合同必发生事件。",
      "artifactType 必须是 ScenePlan。",
    ], ["EpisodeContract", "EpisodeMap"])),
  ],
};

export const creativeEpisodeDraftScriptPrompt: PromptAsset<
  CreativeWorkflowPromptInput,
  CreativeEpisodeScript
> = {
  id: "drama.creative.episode.draft_script",
  version: "v1",
  taskType: "writer",
  mode: "structured",
  language: "zh",
  contextPolicy: { maxTokensBudget: 8000 },
  outputSchema: creativeEpisodeScriptSchema,
  repairPolicy: { maxAttempts: 2 },
  render: (input) => [
    new SystemMessage([
      shortDramaSystem,
      "你现在是台本编剧：对白密集、冲突推进快，避免大段心理描写。",
    ].join("\n")),
    new HumanMessage(humanBase(input, [
      "必须消费 EpisodeMap + EpisodeContract + ScenePlan（见上游上下文）生成 EpisodeScript。",
      "场次与合同/分场对齐；分场 heading、动作、对白与 visualAnchor。",
      "artifactType 必须是 EpisodeScript。",
    ], ["EpisodeMap", "EpisodeContract", "ScenePlan"])),
  ],
  postValidate: (output) => output,
};

export const creativeEpisodeFeedbackPrompt: PromptAsset<
  CreativeWorkflowPromptInput,
  CreativeFeedback
> = {
  id: "drama.creative.episode.feedback",
  version: "v1",
  taskType: "review",
  mode: "structured",
  language: "zh",
  contextPolicy: { maxTokensBudget: 5000 },
  outputSchema: creativeFeedbackSchema,
  repairPolicy: { maxAttempts: 2 },
  render: (input) => [
    new SystemMessage([
      shortDramaSystem,
      "你现在是创作反馈审稿：检查合同完成度与关系变化，只给候选反馈，不直接接受剧本。",
    ].join("\n")),
    new HumanMessage(humanBase(input, [
      "必须消费 EpisodeScript（及合同/分场若存在）输出 CreativeFeedback。",
      "至少两条证据化条目与 overall 结论。",
      "artifactType 必须是 CreativeFeedback。",
    ], ["EpisodeScript", "EpisodeContract", "ScenePlan", "EpisodeMap"])),
  ],
};

/** AI candidate extraction BEFORE episode.accept — never auto-accept / never write dramaStateEntry. */
export const creativeEpisodeExtractStateDeltaPrompt: PromptAsset<
  CreativeWorkflowPromptInput,
  CreativeStateDelta
> = {
  id: "drama.creative.episode.extract_state_delta",
  version: "v1",
  taskType: "state_resolution",
  mode: "structured",
  language: "zh",
  contextPolicy: { maxTokensBudget: 5000 },
  outputSchema: creativeStateDeltaSchema,
  repairPolicy: { maxAttempts: 2 },
  render: (input) => [
    new SystemMessage([
      shortDramaSystem,
      "你现在做 state_resolution：从剧本与反馈提炼 StateDelta 候选。",
      "输出仅为 ready_for_review 候选层；不得声称已写入正式故事状态。",
      "正式接受与物化由用户确认门 episode.accept 与本地 commit_state 完成。",
    ].join("\n")),
    new HumanMessage(humanBase(input, [
      "必须消费 EpisodeScript 与 CreativeFeedback（见上游上下文）。",
      "输出 StateDelta：至少一条 fact/knowledge/relationship 条目，以及 promiseUpdates。",
      "artifactType 必须是 StateDelta。",
    ], ["EpisodeScript", "CreativeFeedback"])),
  ],
};

/** stepKey → registered PromptAsset for AI generation path. */
export const CREATIVE_WORKFLOW_PROMPT_BY_STEP = {
  "intake.normalize": creativeIntakeNormalizePrompt,
  "story.generate_candidates": creativeStoryCandidatesPrompt,
  "characters.generate": creativeCharactersGeneratePrompt,
  "series.generate_episode_map": creativeSeriesEpisodeMapPrompt,
  "episode.build_contract": creativeEpisodeContractPrompt,
  "episode.plan_scenes": creativeEpisodePlanScenesPrompt,
  "episode.draft_script": creativeEpisodeDraftScriptPrompt,
  "episode.feedback": creativeEpisodeFeedbackPrompt,
  "episode.extract_state_delta": creativeEpisodeExtractStateDeltaPrompt,
} as const;

export type CreativeWorkflowPromptStepKey = keyof typeof CREATIVE_WORKFLOW_PROMPT_BY_STEP;

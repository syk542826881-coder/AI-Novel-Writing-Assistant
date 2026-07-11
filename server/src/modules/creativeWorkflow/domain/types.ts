/**
 * Phase 1 Creative Workflow — domain constants and types.
 * Cockpit main flow + three graph projections (no infinite canvas).
 */

export const CREATIVE_PROJECT_TYPE_DRAMA = "drama" as const;
export const CREATIVE_WORKFLOW_ID_VERTICAL_SLICE = "drama.v1.vertical_slice" as const;

export const CREATIVE_TASK_STATUSES = [
  "queued",
  "running",
  "waiting_confirmation",
  "paused",
  "failed",
  "succeeded",
  "cancelled",
] as const;
export type CreativeTaskStatus = (typeof CREATIVE_TASK_STATUSES)[number];

export const CREATIVE_STEP_STATUSES = [
  "queued",
  "running",
  "waiting_confirmation",
  "succeeded",
  "failed",
  "skipped",
  "cancelled",
] as const;
export type CreativeStepStatus = (typeof CREATIVE_STEP_STATUSES)[number];

export const CREATIVE_ARTIFACT_STATUSES = [
  "candidate",
  "ready_for_review",
  "accepted",
  "locked",
  "stale",
  "superseded",
  "rejected",
  "failed",
] as const;
export type CreativeArtifactStatus = (typeof CREATIVE_ARTIFACT_STATUSES)[number];

export const CREATIVE_DECISION_TYPES = [
  "select",
  "accept",
  "reject",
  "lock",
  "unlock",
  "merge",
  "continue",
  "rollback",
  "state_commit",
] as const;
export type CreativeDecisionType = (typeof CREATIVE_DECISION_TYPES)[number];

/**
 * Vertical-slice step keys in execution order.
 * episode.extract_state_delta is AI candidate generation before the single
 * user confirmation gate (episode.accept). commit_state is local materialize only.
 */
export const VERTICAL_SLICE_STEPS = [
  { key: "intake.normalize", label: "整理项目意图", stage: "intent" },
  { key: "story.generate_candidates", label: "生成故事方向", stage: "story" },
  { key: "story.accept", label: "确认故事方向", stage: "story", requiresConfirmation: true },
  { key: "characters.generate", label: "生成人物关系", stage: "characters" },
  { key: "characters.accept", label: "确认人物关系", stage: "characters", requiresConfirmation: true },
  { key: "series.generate_episode_map", label: "生成三集剧情地图", stage: "series" },
  { key: "series.accept", label: "确认剧情地图", stage: "series", requiresConfirmation: true },
  { key: "episode.build_contract", label: "生成第1集合同", stage: "episode" },
  { key: "episode.plan_scenes", label: "分场规划", stage: "episode" },
  { key: "episode.draft_script", label: "生成剧本", stage: "episode" },
  { key: "episode.feedback", label: "创作反馈", stage: "episode" },
  { key: "episode.extract_state_delta", label: "提炼状态差", stage: "episode" },
  { key: "episode.accept", label: "接受剧本与状态差", stage: "episode", requiresConfirmation: true },
  { key: "episode.commit_state", label: "提交故事状态", stage: "episode" },
  { key: "export.build", label: "导出 Markdown/JSON", stage: "export" },
] as const;

export type VerticalSliceStepKey = (typeof VERTICAL_SLICE_STEPS)[number]["key"];

export const ARTIFACT_TYPES = {
  projectIntent: "ProjectIntent",
  storyKernelCandidates: "StoryKernelCandidates",
  storyKernel: "StoryKernel",
  characterGraph: "CharacterRelationshipGraph",
  episodeMap: "EpisodeMap",
  episodeContract: "EpisodeContract",
  scenePlan: "ScenePlan",
  episodeScript: "EpisodeScript",
  creativeFeedback: "CreativeFeedback",
  stateDelta: "StateDelta",
  exportPackage: "ExportPackage",
} as const;

export type CreativeArtifactType = (typeof ARTIFACT_TYPES)[keyof typeof ARTIFACT_TYPES];

export const GRAPH_VIEW_TYPES = [
  "character_relationship",
  "storyworld",
  "series_structure",
] as const;
export type GraphViewType = (typeof GRAPH_VIEW_TYPES)[number];

export interface GraphNodeDto {
  id: string;
  label: string;
  kind: string;
  sourceArtifactVersionId: string | null;
  validFromEpisode: number | null;
  validToEpisode: number | null;
  changeReason: string | null;
  data: Record<string, unknown>;
}

export interface GraphEdgeDto {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  kind: string;
  label: string | null;
  sourceArtifactVersionId: string | null;
  validFromEpisode: number | null;
  validToEpisode: number | null;
  changeReason: string | null;
  data: Record<string, unknown>;
}

export interface GraphProjectionDto {
  viewType: GraphViewType;
  projectId: string;
  episodeSnapshot: number | null;
  nodes: GraphNodeDto[];
  edges: GraphEdgeDto[];
  sourceVersionIds: string[];
  generatedAt: string;
}

export interface CreativeViewStateDto {
  id: string;
  projectId: string;
  viewType: GraphViewType;
  layout: Record<string, { x: number; y: number }>;
  collapsedGroups: string[];
  filters: Record<string, unknown>;
  focusNodeId: string | null;
  episodeSnapshot: number | null;
}

export interface ResumeTarget {
  stepKey: string;
  stage: string;
  reason: string;
}

export function stepMeta(stepKey: string) {
  return VERTICAL_SLICE_STEPS.find((s) => s.key === stepKey) ?? null;
}

export function nextStepKey(currentKey: string | null | undefined): string | null {
  if (!currentKey) {
    return VERTICAL_SLICE_STEPS[0]?.key ?? null;
  }
  const idx = VERTICAL_SLICE_STEPS.findIndex((s) => s.key === currentKey);
  if (idx < 0 || idx >= VERTICAL_SLICE_STEPS.length - 1) {
    return null;
  }
  return VERTICAL_SLICE_STEPS[idx + 1].key;
}

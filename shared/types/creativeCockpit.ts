/**
 * Phase 2 Creative Cockpit — shared projection contracts.
 * Views are read-only projections of Phase 1 creative workflow authority.
 * View state (layout/filter/focus) is never story fact.
 */

export const CREATIVE_COCKPIT_STAGES = [
  {
    id: "intent",
    order: 1,
    label: "说清想法",
    beginnerHint: "用一句话写下你想拍的故事，系统会帮你整理成可推进的创作目标。",
    stepKeys: ["intake.normalize"],
  },
  {
    id: "story",
    order: 2,
    label: "选定故事方向",
    beginnerHint: "从几个故事方向里选一个最想拍的，确认后才会进入人物设计。",
    stepKeys: ["story.generate_candidates", "story.accept"],
  },
  {
    id: "characters",
    order: 3,
    label: "确认人物关系",
    beginnerHint: "看清谁和谁有表面关系、隐藏利益与秘密，确认后进入分集地图。",
    stepKeys: ["characters.generate", "characters.accept"],
  },
  {
    id: "series",
    order: 4,
    label: "确认三集地图",
    beginnerHint: "先把前三集的目标、钩子与伏笔排好，新手也能看懂整条推进线。",
    stepKeys: ["series.generate_episode_map", "series.accept"],
  },
  {
    id: "contract",
    order: 5,
    label: "锁定第1集合同",
    beginnerHint: "明确第1集必须兑现的戏剧任务，避免后面写散。",
    stepKeys: ["episode.build_contract"],
  },
  {
    id: "scenes",
    order: 6,
    label: "分场规划",
    beginnerHint: "把第1集拆成可执行的场次，每场都有目标与冲突。",
    stepKeys: ["episode.plan_scenes"],
  },
  {
    id: "script",
    order: 7,
    label: "剧本定稿",
    beginnerHint: "阅读剧本与反馈，并查看待确认的状态更新；一次确认后才会写入正式故事状态。",
    stepKeys: [
      "episode.draft_script",
      "episode.feedback",
      "episode.extract_state_delta",
      "episode.accept",
    ],
  },
  {
    id: "export",
    order: 8,
    label: "提交并导出",
    beginnerHint: "把已确认的状态写入正式记录，并导出 Markdown/JSON，方便继续改稿或交接。",
    stepKeys: ["episode.commit_state", "export.build"],
  },
] as const;

export type CreativeCockpitStageId = (typeof CREATIVE_COCKPIT_STAGES)[number]["id"];

export type CreativeCockpitTaskStatus =
  | "queued"
  | "running"
  | "waiting_confirmation"
  | "paused"
  | "failed"
  | "succeeded"
  | "cancelled";

export type GraphViewType =
  | "character_relationship"
  | "storyworld"
  | "series_structure";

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

export interface CockpitStageProgress {
  stageId: CreativeCockpitStageId;
  order: number;
  label: string;
  beginnerHint: string;
  status: "locked" | "current" | "done" | "needs_attention";
  currentStepKey: string | null;
}

export type NextActionKind =
  | "continue"
  | "confirm"
  | "resume"
  | "recover"
  | "export"
  | "review_graph"
  | "idle";

export interface CockpitNextAction {
  kind: NextActionKind;
  title: string;
  description: string;
  primaryCta: string;
  stageId: CreativeCockpitStageId | null;
  stepKey: string | null;
  requiresUserDecision: boolean;
}

export interface CockpitRecoveryInfo {
  isPaused: boolean;
  isFailed: boolean;
  isWaitingConfirmation: boolean;
  isRecoverable: boolean;
  resumeTargetStepKey: string | null;
  resumeTargetStageId: CreativeCockpitStageId | null;
  reason: string | null;
  userMessage: string;
}

export interface CreativeCockpitProjection {
  mode: "demo" | "live";
  projectId: string;
  taskId: string | null;
  title: string;
  idea: string;
  taskStatus: CreativeCockpitTaskStatus;
  currentStepKey: string | null;
  stages: CockpitStageProgress[];
  currentStageId: CreativeCockpitStageId;
  nextAction: CockpitNextAction;
  recovery: CockpitRecoveryInfo;
  graphs: Record<GraphViewType, GraphProjectionDto>;
  viewStates: Record<GraphViewType, CreativeViewStateDto>;
  episodeOptions: number[];
}

export interface GraphViewFilters {
  keyword: string;
  kinds: string[];
  episodeSnapshot: number | null;
  focusNodeId: string | null;
  showOnlyFocusedNeighborhood: boolean;
}

export const DEFAULT_GRAPH_VIEW_FILTERS: GraphViewFilters = {
  keyword: "",
  kinds: [],
  episodeSnapshot: null,
  focusNodeId: null,
  showOnlyFocusedNeighborhood: false,
};

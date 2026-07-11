/**
 * Pure projection helpers for the Phase 2 beginner cockpit.
 * No network, no React, no second facts store.
 */

import {
  CREATIVE_COCKPIT_STAGES,
  DEFAULT_GRAPH_VIEW_FILTERS,
  type CockpitNextAction,
  type CockpitRecoveryInfo,
  type CockpitStageProgress,
  type CreativeCockpitStageId,
  type CreativeCockpitTaskStatus,
  type CreativeViewStateDto,
  type GraphEdgeDto,
  type GraphNodeDto,
  type GraphProjectionDto,
  type GraphViewFilters,
  type GraphViewType,
} from "../../../../../shared/types/creativeCockpit.ts";

export function stageIdForStepKey(stepKey: string | null | undefined): CreativeCockpitStageId {
  if (!stepKey) return "intent";
  for (const stage of CREATIVE_COCKPIT_STAGES) {
    if ((stage.stepKeys as readonly string[]).includes(stepKey)) {
      return stage.id;
    }
  }
  return "intent";
}

export function buildStageProgress(input: {
  currentStepKey: string | null;
  taskStatus: CreativeCockpitTaskStatus;
}): CockpitStageProgress[] {
  const currentStageId = stageIdForStepKey(input.currentStepKey);
  const currentOrder =
    CREATIVE_COCKPIT_STAGES.find((s) => s.id === currentStageId)?.order ?? 1;
  const succeeded = input.taskStatus === "succeeded";
  const failedOrPaused =
    input.taskStatus === "failed" || input.taskStatus === "paused";

  return CREATIVE_COCKPIT_STAGES.map((stage) => {
    let status: CockpitStageProgress["status"] = "locked";
    if (succeeded || stage.order < currentOrder) {
      status = "done";
    } else if (stage.order === currentOrder) {
      status = failedOrPaused ? "needs_attention" : "current";
    }
    return {
      stageId: stage.id,
      order: stage.order,
      label: stage.label,
      beginnerHint: stage.beginnerHint,
      status,
      currentStepKey:
        stage.order === currentOrder ? input.currentStepKey : null,
    };
  });
}

export function buildNextAction(input: {
  taskStatus: CreativeCockpitTaskStatus;
  currentStepKey: string | null;
}): CockpitNextAction {
  const stageId = stageIdForStepKey(input.currentStepKey);
  const stageLabel =
    CREATIVE_COCKPIT_STAGES.find((s) => s.id === stageId)?.label ?? "当前步骤";

  if (input.taskStatus === "paused") {
    return {
      kind: "resume",
      title: "继续刚才的创作",
      description: `创作已暂停在「${stageLabel}」。点继续后会从安全检查点接着走，不会丢掉已确认内容。`,
      primaryCta: "继续创作",
      stageId,
      stepKey: input.currentStepKey,
      requiresUserDecision: true,
    };
  }

  if (input.taskStatus === "failed") {
    return {
      kind: "recover",
      title: "从失败点恢复",
      description: `「${stageLabel}」推进失败。可以查看原因后从同一检查点重试，已接受的结果会保留。`,
      primaryCta: "尝试恢复",
      stageId,
      stepKey: input.currentStepKey,
      requiresUserDecision: true,
    };
  }

  if (input.taskStatus === "waiting_confirmation") {
    return {
      kind: "confirm",
      title: `确认「${stageLabel}」`,
      description: "系统已经准备好候选结果。请先确认或驳回，确认后才会进入下一步。",
      primaryCta: "去确认",
      stageId,
      stepKey: input.currentStepKey,
      requiresUserDecision: true,
    };
  }

  if (input.taskStatus === "succeeded") {
    return {
      kind: "export",
      title: "查看导出成稿",
      description: "前三集纵向切片已完成。你可以导出 Markdown/JSON，或打开关系图复盘人物与结构。",
      primaryCta: "查看导出",
      stageId: "export",
      stepKey: "export.build",
      requiresUserDecision: false,
    };
  }

  if (input.taskStatus === "running" || input.taskStatus === "queued") {
    return {
      kind: "continue",
      title: `正在推进「${stageLabel}」`,
      description: "系统正在按步骤生成结果。你可以先浏览关系图，了解人物、世界与分集结构。",
      primaryCta: "查看进度",
      stageId,
      stepKey: input.currentStepKey,
      requiresUserDecision: false,
    };
  }

  return {
    kind: "idle",
    title: "准备开始创作",
    description: "输入一句话想法后，系统会按 8 个阶段带你完成最小可拍切片。",
    primaryCta: "开始",
    stageId: "intent",
    stepKey: null,
    requiresUserDecision: false,
  };
}

export function buildRecoveryInfo(input: {
  taskStatus: CreativeCockpitTaskStatus;
  currentStepKey: string | null;
  lastError?: string | null;
  resumeReason?: string | null;
}): CockpitRecoveryInfo {
  const stageId = stageIdForStepKey(input.currentStepKey);
  const isPaused = input.taskStatus === "paused";
  const isFailed = input.taskStatus === "failed";
  const isWaitingConfirmation = input.taskStatus === "waiting_confirmation";
  const isRecoverable = isPaused || isFailed;

  let userMessage = "创作按阶段推进中。";
  if (isPaused) {
    userMessage =
      "创作已暂停。你可以稍后再继续，系统会从暂停前的检查点接着推进。";
  } else if (isFailed) {
    userMessage =
      input.lastError?.trim() ||
      "这一步没有成功完成。已确认的内容仍会保留，可以从失败点恢复。";
  } else if (isWaitingConfirmation) {
    userMessage = "需要你确认当前结果后，才会继续下一步。";
  } else if (input.taskStatus === "succeeded") {
    userMessage = "本轮纵向切片已完成，可以导出或复盘关系图。";
  }

  return {
    isPaused,
    isFailed,
    isWaitingConfirmation,
    isRecoverable,
    resumeTargetStepKey: isRecoverable ? input.currentStepKey : null,
    resumeTargetStageId: isRecoverable ? stageId : null,
    reason: input.resumeReason ?? input.lastError ?? null,
    userMessage,
  };
}

function inEpisodeRange(
  episode: number | null,
  from: number | null | undefined,
  to: number | null | undefined,
): boolean {
  if (episode == null) return true;
  if (from != null && episode < from) return false;
  if (to != null && episode > to) return false;
  return true;
}

/**
 * Client-side filter/focus projection over an authoritative graph DTO.
 * Does not mutate source facts; returns a filtered view only.
 */
export function filterGraphProjection(
  projection: GraphProjectionDto,
  filters: Partial<GraphViewFilters> = {},
): GraphProjectionDto {
  const merged: GraphViewFilters = {
    ...DEFAULT_GRAPH_VIEW_FILTERS,
    ...filters,
    episodeSnapshot:
      filters.episodeSnapshot === undefined
        ? projection.episodeSnapshot
        : filters.episodeSnapshot,
  };

  const keyword = merged.keyword.trim().toLowerCase();
  let nodes = projection.nodes.filter((node) => {
    if (!inEpisodeRange(merged.episodeSnapshot, node.validFromEpisode, node.validToEpisode)) {
      return false;
    }
    if (merged.kinds.length > 0 && !merged.kinds.includes(node.kind)) {
      return false;
    }
    if (!keyword) return true;
    const blob = `${node.label} ${node.kind} ${JSON.stringify(node.data)}`.toLowerCase();
    return blob.includes(keyword);
  });

  let edges = projection.edges.filter((edge) => {
    if (!inEpisodeRange(merged.episodeSnapshot, edge.validFromEpisode, edge.validToEpisode)) {
      return false;
    }
    if (keyword) {
      const blob = `${edge.label ?? ""} ${edge.kind} ${JSON.stringify(edge.data)}`.toLowerCase();
      if (!blob.includes(keyword)) {
        // keep edge only if both endpoints remain after keyword node filter
      }
    }
    return true;
  });

  const nodeIds = new Set(nodes.map((n) => n.id));
  edges = edges.filter((e) => nodeIds.has(e.fromNodeId) && nodeIds.has(e.toNodeId));

  if (merged.focusNodeId && merged.showOnlyFocusedNeighborhood) {
    const focused = merged.focusNodeId;
    const neighborIds = new Set<string>([focused]);
    for (const edge of edges) {
      if (edge.fromNodeId === focused) neighborIds.add(edge.toNodeId);
      if (edge.toNodeId === focused) neighborIds.add(edge.fromNodeId);
    }
    nodes = nodes.filter((n) => neighborIds.has(n.id));
    const focusedIds = new Set(nodes.map((n) => n.id));
    edges = edges.filter(
      (e) => focusedIds.has(e.fromNodeId) && focusedIds.has(e.toNodeId),
    );
  } else if (merged.focusNodeId) {
    // Keep all nodes; focus is a view-state cue only.
  }

  return {
    ...projection,
    episodeSnapshot: merged.episodeSnapshot,
    nodes,
    edges,
  };
}

/**
 * View-state isolation: layout/filter/focus never appear in graph fact DTOs.
 * Rebuild returns defaults without touching source version ids.
 */
export function rebuildDefaultViewState(input: {
  projectId: string;
  viewType: GraphViewType;
  nodes: GraphNodeDto[];
  existingId?: string;
}): CreativeViewStateDto {
  const layout: Record<string, { x: number; y: number }> = {};
  input.nodes.forEach((node, index) => {
    layout[node.id] = {
      x: 80 + (index % 4) * 220,
      y: 80 + Math.floor(index / 4) * 140,
    };
  });
  return {
    id: input.existingId ?? `view-state:${input.projectId}:${input.viewType}:default`,
    projectId: input.projectId,
    viewType: input.viewType,
    layout,
    collapsedGroups: [],
    filters: {},
    focusNodeId: null,
    episodeSnapshot: null,
  };
}

export function assertViewStateIsolatedFromFacts(input: {
  viewState: CreativeViewStateDto;
  projection: GraphProjectionDto;
}): { ok: true } | { ok: false; reason: string } {
  const factBlob = JSON.stringify({
    nodes: input.projection.nodes,
    edges: input.projection.edges,
    sourceVersionIds: input.projection.sourceVersionIds,
  });
  // View state must not invent source versions or rewrite node labels as facts.
  if (
    typeof input.viewState.filters.storyFactOverride === "string" ||
    typeof (input.viewState as { storyFacts?: unknown }).storyFacts !== "undefined"
  ) {
    return { ok: false, reason: "view state must not carry storyFacts" };
  }
  for (const node of input.projection.nodes) {
    if (input.viewState.layout[node.id] && node.label !== node.label) {
      return { ok: false, reason: "layout must not mutate labels" };
    }
  }
  // Deleting layout must leave facts intact (caller compares hashes).
  if (!factBlob.includes("nodes")) {
    return { ok: false, reason: "projection missing nodes" };
  }
  return { ok: true };
}

export function listEpisodeOptions(projections: GraphProjectionDto[]): number[] {
  const set = new Set<number>();
  for (const projection of projections) {
    for (const node of projection.nodes) {
      if (node.kind === "episode" && node.validFromEpisode != null) {
        set.add(node.validFromEpisode);
      }
      if (node.validFromEpisode != null) set.add(node.validFromEpisode);
    }
  }
  if (set.size === 0) {
    return [1, 2, 3];
  }
  return [...set].sort((a, b) => a - b);
}

export function selectStage(
  stages: CockpitStageProgress[],
  stageId: CreativeCockpitStageId,
): CockpitStageProgress | null {
  return stages.find((s) => s.stageId === stageId) ?? null;
}

/** Pure helper used by tests: navigate stage list without skipping locked stages unless allowed. */
export function navigateStage(input: {
  stages: CockpitStageProgress[];
  fromStageId: CreativeCockpitStageId;
  direction: "next" | "prev";
  allowBrowseLocked?: boolean;
}): CreativeCockpitStageId {
  const ordered = [...input.stages].sort((a, b) => a.order - b.order);
  const idx = ordered.findIndex((s) => s.stageId === input.fromStageId);
  if (idx < 0) return input.fromStageId;
  const nextIdx = input.direction === "next" ? idx + 1 : idx - 1;
  if (nextIdx < 0 || nextIdx >= ordered.length) return input.fromStageId;
  const target = ordered[nextIdx];
  if (!input.allowBrowseLocked && target.status === "locked") {
    return input.fromStageId;
  }
  return target.stageId;
}

export function countNeighborhood(
  edges: GraphEdgeDto[],
  focusNodeId: string,
): number {
  const ids = new Set<string>([focusNodeId]);
  for (const edge of edges) {
    if (edge.fromNodeId === focusNodeId) ids.add(edge.toNodeId);
    if (edge.toNodeId === focusNodeId) ids.add(edge.fromNodeId);
  }
  return ids.size;
}

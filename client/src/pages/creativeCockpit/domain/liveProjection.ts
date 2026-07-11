/**
 * Pure helpers: map live creative-workflow task + accepted graphs into cockpit projection.
 * Candidate artifacts never become graph facts here — graphs must come from accepted-only API.
 */

import type {
  CreativeCockpitProjection,
  CreativeCockpitTaskStatus,
  CreativeViewStateDto,
  GraphProjectionDto,
  GraphViewType,
} from "../../../../../shared/types/creativeCockpit.ts";
import type {
  CreativeWorkflowGateDto,
  CreativeWorkflowTaskDto,
} from "../../../api/creativeWorkflow.ts";
import {
  buildNextAction,
  buildRecoveryInfo,
  buildStageProgress,
  listEpisodeOptions,
  rebuildDefaultViewState,
  stageIdForStepKey,
} from "./cockpitProjection.ts";

const EMPTY_GRAPH_TYPES: GraphViewType[] = [
  "character_relationship",
  "storyworld",
  "series_structure",
];

export function parseSeedIdea(seedPayloadJson: string | null | undefined): string {
  if (!seedPayloadJson) return "";
  try {
    const parsed = JSON.parse(seedPayloadJson) as { idea?: unknown };
    return typeof parsed.idea === "string" ? parsed.idea.trim() : "";
  } catch {
    return "";
  }
}

export function normalizeTaskStatus(status: string | null | undefined): CreativeCockpitTaskStatus {
  switch (status) {
    case "queued":
    case "running":
    case "waiting_confirmation":
    case "paused":
    case "failed":
    case "succeeded":
    case "cancelled":
      return status;
    case "waiting_approval":
      return "waiting_confirmation";
    default:
      return "running";
  }
}

export function emptyGraphProjection(
  projectId: string,
  viewType: GraphViewType,
): GraphProjectionDto {
  return {
    viewType,
    projectId,
    episodeSnapshot: null,
    nodes: [],
    edges: [],
    sourceVersionIds: [],
    generatedAt: new Date(0).toISOString(),
  };
}

export function emptyViewState(
  projectId: string,
  viewType: GraphViewType,
): CreativeViewStateDto {
  return rebuildDefaultViewState({
    projectId,
    viewType,
    nodes: [],
  });
}

export function emptyGraphBundle(projectId: string): {
  graphs: Record<GraphViewType, GraphProjectionDto>;
  viewStates: Record<GraphViewType, CreativeViewStateDto>;
} {
  const graphs = {} as Record<GraphViewType, GraphProjectionDto>;
  const viewStates = {} as Record<GraphViewType, CreativeViewStateDto>;
  for (const viewType of EMPTY_GRAPH_TYPES) {
    graphs[viewType] = emptyGraphProjection(projectId, viewType);
    viewStates[viewType] = emptyViewState(projectId, viewType);
  }
  return { graphs, viewStates };
}

/**
 * Build cockpit projection from authoritative task + accepted-only graph DTOs.
 * Never invents acceptance; gate metadata is display/action context only.
 */
export function buildLiveCockpitProjection(input: {
  task: CreativeWorkflowTaskDto;
  graphs: Record<GraphViewType, GraphProjectionDto>;
  viewStates?: Partial<Record<GraphViewType, CreativeViewStateDto>>;
  gate?: CreativeWorkflowGateDto | null;
}): CreativeCockpitProjection {
  const taskStatus = normalizeTaskStatus(input.task.status);
  const currentStepKey = input.task.currentItemKey ?? null;
  const stages = buildStageProgress({ currentStepKey, taskStatus });
  const currentStageId =
    stages.find((s) => s.status === "current" || s.status === "needs_attention")?.stageId
    ?? stageIdForStepKey(currentStepKey);
  const idea = parseSeedIdea(input.task.seedPayloadJson);
  const graphs = { ...input.graphs };
  for (const viewType of EMPTY_GRAPH_TYPES) {
    if (!graphs[viewType]) {
      graphs[viewType] = emptyGraphProjection(input.task.projectId, viewType);
    }
  }
  const viewStates = {} as Record<GraphViewType, CreativeViewStateDto>;
  for (const viewType of EMPTY_GRAPH_TYPES) {
    viewStates[viewType] =
      input.viewStates?.[viewType]
      ?? emptyViewState(input.task.projectId, viewType);
  }

  return {
    mode: "live",
    projectId: input.task.projectId,
    taskId: input.task.id,
    title: input.task.title || "未命名短剧",
    idea: idea || "（尚未填写想法）",
    taskStatus,
    currentStepKey,
    stages,
    currentStageId,
    nextAction: buildNextAction({ currentStepKey, taskStatus }),
    recovery: buildRecoveryInfo({
      currentStepKey,
      taskStatus,
      lastError: input.task.lastError,
      resumeReason: input.task.checkpointSummary,
    }),
    graphs,
    viewStates,
    episodeOptions: listEpisodeOptions(Object.values(graphs)),
  };
}

export function resolvePrimaryActionApi(kind: string): {
  apiAction:
    | "confirm"
    | "resume"
    | "recover"
    | "export"
    | "continue"
    | "idle"
    | "review_graph"
    | "none";
  requiresGate: boolean;
} {
  switch (kind) {
    case "confirm":
      return { apiAction: "confirm", requiresGate: true };
    case "resume":
      return { apiAction: "resume", requiresGate: false };
    case "recover":
      return { apiAction: "recover", requiresGate: false };
    case "export":
      return { apiAction: "export", requiresGate: false };
    case "continue":
      return { apiAction: "continue", requiresGate: false };
    case "review_graph":
      return { apiAction: "review_graph", requiresGate: false };
    case "idle":
      return { apiAction: "idle", requiresGate: false };
    default:
      return { apiAction: "none", requiresGate: false };
  }
}

/**
 * Client must never invent acceptance: confirm only when server says waiting_confirmation
 * and stepKey matches currentItemKey. versionId/candidate come from server gate when present.
 */
export function buildConfirmRequest(input: {
  task: CreativeWorkflowTaskDto;
  gate?: CreativeWorkflowGateDto | null;
  selectedCandidateId?: string | null;
}): { ok: true; stepKey: string; versionId?: string; selectedCandidateId?: string }
  | { ok: false; reason: string } {
  const status = normalizeTaskStatus(input.task.status);
  if (status !== "waiting_confirmation") {
    return { ok: false, reason: "当前不在待确认状态，无法确认。" };
  }
  const stepKey = input.task.currentItemKey;
  if (!stepKey) {
    return { ok: false, reason: "缺少当前确认步骤，请稍后重试。" };
  }
  if (input.gate?.stepKey && input.gate.stepKey !== stepKey) {
    return { ok: false, reason: "确认步骤与任务不一致，请刷新后重试。" };
  }
  const selectedCandidateId =
    input.selectedCandidateId
    ?? input.gate?.candidates?.[0]?.id
    ?? undefined;
  return {
    ok: true,
    stepKey,
    versionId: input.gate?.versionId ?? undefined,
    selectedCandidateId,
  };
}

export function buildRejectRequest(input: {
  task: CreativeWorkflowTaskDto;
  gate?: CreativeWorkflowGateDto | null;
  rationale?: string;
}): { ok: true; versionId: string; rationale?: string } | { ok: false; reason: string } {
  const status = normalizeTaskStatus(input.task.status);
  if (status !== "waiting_confirmation") {
    return { ok: false, reason: "当前不在待确认状态，无法驳回。" };
  }
  const versionId = input.gate?.versionId;
  if (!versionId) {
    return { ok: false, reason: "没有可驳回的候选版本。请刷新任务后重试。" };
  }
  return {
    ok: true,
    versionId,
    rationale: input.rationale,
  };
}

/** Graphs must only reflect accepted sources; candidate-only source ids are invalid for formal views. */
export function assertAcceptedOnlyGraphSources(input: {
  graphs: Record<GraphViewType, GraphProjectionDto>;
  candidateVersionIds?: string[];
}): { ok: true } | { ok: false; reason: string } {
  const candidates = new Set(input.candidateVersionIds ?? []);
  if (candidates.size === 0) return { ok: true };
  for (const graph of Object.values(input.graphs)) {
    for (const versionId of graph.sourceVersionIds) {
      if (candidates.has(versionId)) {
        return {
          ok: false,
          reason: `graph ${graph.viewType} includes candidate source ${versionId}`,
        };
      }
    }
    for (const node of graph.nodes) {
      if (node.sourceArtifactVersionId && candidates.has(node.sourceArtifactVersionId)) {
        return {
          ok: false,
          reason: `graph ${graph.viewType} node uses candidate source`,
        };
      }
    }
    for (const edge of graph.edges) {
      if (edge.sourceArtifactVersionId && candidates.has(edge.sourceArtifactVersionId)) {
        return {
          ok: false,
          reason: `graph ${graph.viewType} edge uses candidate source`,
        };
      }
    }
  }
  return { ok: true };
}

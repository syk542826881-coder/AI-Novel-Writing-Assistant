/**
 * Live cockpit controller: maps next-action kinds to real creative-workflow API calls.
 * No client-side acceptance inventing; confirmation uses server gate + current step only.
 */

import type { CreativeCockpitProjection } from "../../../../../shared/types/creativeCockpit.ts";
import type {
  CreativeWorkflowExportPackage,
  CreativeWorkflowGateDto,
  CreativeWorkflowTaskDto,
} from "../../../api/creativeWorkflow.ts";
import {
  confirmCreativeWorkflowStep,
  getCreativeWorkflowExport,
  getCreativeWorkflowTask,
  loadCreativeGraphBundle,
  pauseCreativeWorkflowTask,
  rejectCreativeWorkflowVersion,
  resumeCreativeWorkflowTask,
  startCreativeWorkflowVerticalSlice,
} from "../../../api/creativeWorkflow.ts";
import {
  buildConfirmRequest,
  buildLiveCockpitProjection,
  buildRejectRequest,
  emptyGraphBundle,
  resolvePrimaryActionApi,
} from "./liveProjection.ts";

export type LiveLoadState =
  | "idle"
  | "loading"
  | "ready"
  | "empty"
  | "error";

export type LiveActionState =
  | "idle"
  | "in_flight"
  | "success"
  | "error";

export interface LiveCockpitSnapshot {
  loadState: LiveLoadState;
  actionState: LiveActionState;
  projection: CreativeCockpitProjection | null;
  task: CreativeWorkflowTaskDto | null;
  gate: CreativeWorkflowGateDto | null;
  errorMessage: string | null;
  actionMessage: string | null;
  exportResult: CreativeWorkflowExportPackage | null;
}

export function createEmptyLiveSnapshot(): LiveCockpitSnapshot {
  return {
    loadState: "idle",
    actionState: "idle",
    projection: null,
    task: null,
    gate: null,
    errorMessage: null,
    actionMessage: null,
    exportResult: null,
  };
}

function errorMessageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (typeof error === "string" && error.trim()) return error.trim();
  return fallback;
}

export async function fetchLiveCockpitSnapshot(taskId: string): Promise<{
  projection: CreativeCockpitProjection;
  task: CreativeWorkflowTaskDto;
  gate: CreativeWorkflowGateDto | null;
}> {
  const task = await getCreativeWorkflowTask(taskId);
  const gate = task.gate ?? null;
  let graphsBundle: Awaited<ReturnType<typeof loadCreativeGraphBundle>>;
  try {
    graphsBundle = await loadCreativeGraphBundle(task.projectId);
  } catch {
    // Graphs may be empty before first accept; keep cockpit usable.
    graphsBundle = emptyGraphBundle(task.projectId);
  }
  const projection = buildLiveCockpitProjection({
    task,
    graphs: graphsBundle.graphs,
    viewStates: graphsBundle.viewStates,
    gate,
  });
  return { projection, task, gate };
}

export async function startLiveVerticalSlice(input: {
  projectId: string;
  title: string;
  idea: string;
}): Promise<{
  projection: CreativeCockpitProjection;
  task: CreativeWorkflowTaskDto;
  gate: CreativeWorkflowGateDto | null;
}> {
  const started = await startCreativeWorkflowVerticalSlice(input);
  const taskId = started.task?.id;
  if (!taskId) {
    throw new Error("启动成功但未返回任务编号，请打开任务中心查看。");
  }
  return fetchLiveCockpitSnapshot(taskId);
}

export async function refreshLiveGraphs(
  projectId: string,
  episode?: number | null,
): Promise<{
  graphs: CreativeCockpitProjection["graphs"];
  viewStates: CreativeCockpitProjection["viewStates"];
}> {
  try {
    return await loadCreativeGraphBundle(projectId, episode);
  } catch {
    return emptyGraphBundle(projectId);
  }
}

/**
 * Execute the single primary action against the real API.
 * Returns updated snapshot fields; caller merges into React state.
 */
export async function executePrimaryLiveAction(input: {
  projection: CreativeCockpitProjection;
  task: CreativeWorkflowTaskDto;
  gate: CreativeWorkflowGateDto | null;
  selectedCandidateId?: string | null;
}): Promise<{
  projection: CreativeCockpitProjection;
  task: CreativeWorkflowTaskDto;
  gate: CreativeWorkflowGateDto | null;
  actionMessage: string;
  exportResult: CreativeWorkflowExportPackage | null;
}> {
  const { apiAction } = resolvePrimaryActionApi(input.projection.nextAction.kind);

  if (apiAction === "confirm") {
    const req = buildConfirmRequest({
      task: input.task,
      gate: input.gate,
      selectedCandidateId: input.selectedCandidateId,
    });
    if (!req.ok) {
      throw new Error(req.reason);
    }
    await confirmCreativeWorkflowStep({
      taskId: input.task.id,
      stepKey: req.stepKey,
      versionId: req.versionId,
      selectedCandidateId: req.selectedCandidateId,
    });
    const refreshed = await fetchLiveCockpitSnapshot(input.task.id);
    return {
      ...refreshed,
      actionMessage: "已确认当前结果，系统会继续下一步。",
      exportResult: null,
    };
  }

  if (apiAction === "resume" || apiAction === "recover" || apiAction === "continue") {
    // continue/recover both hit resume; server is source of truth for gate/status.
    await resumeCreativeWorkflowTask(input.task.id);
    const refreshed = await fetchLiveCockpitSnapshot(input.task.id);
    const message =
      apiAction === "recover"
        ? "已从失败点尝试恢复。"
        : apiAction === "resume"
          ? "已继续创作。"
          : "已刷新并继续推进。";
    return {
      ...refreshed,
      actionMessage: message,
      exportResult: null,
    };
  }

  if (apiAction === "export") {
    const exportResult = await getCreativeWorkflowExport(input.task.projectId);
    const refreshed = await fetchLiveCockpitSnapshot(input.task.id);
    return {
      ...refreshed,
      actionMessage: "导出已准备好（Markdown / JSON，同源已确认剧本）。",
      exportResult,
    };
  }

  if (apiAction === "review_graph" || apiAction === "idle") {
    const refreshed = await fetchLiveCockpitSnapshot(input.task.id);
    return {
      ...refreshed,
      actionMessage:
        apiAction === "idle"
          ? "填写想法并开始后，系统会按 8 个阶段带你推进。"
          : "可以切换下方三张关系图复盘人物与结构。",
      exportResult: null,
    };
  }

  throw new Error("当前没有可执行的下一步，请刷新后重试。");
}

export async function executeRejectLiveAction(input: {
  task: CreativeWorkflowTaskDto;
  gate: CreativeWorkflowGateDto | null;
  rationale?: string;
}): Promise<{
  projection: CreativeCockpitProjection;
  task: CreativeWorkflowTaskDto;
  gate: CreativeWorkflowGateDto | null;
  actionMessage: string;
}> {
  const req = buildRejectRequest(input);
  if (!req.ok) {
    throw new Error(req.reason);
  }
  await rejectCreativeWorkflowVersion({
    taskId: input.task.id,
    versionId: req.versionId,
    rationale: req.rationale,
  });
  const refreshed = await fetchLiveCockpitSnapshot(input.task.id);
  return {
    ...refreshed,
    actionMessage: "已驳回当前候选。确认前不会写入正式故事事实。",
  };
}

export async function executePauseLiveAction(taskId: string): Promise<{
  projection: CreativeCockpitProjection;
  task: CreativeWorkflowTaskDto;
  gate: CreativeWorkflowGateDto | null;
  actionMessage: string;
}> {
  await pauseCreativeWorkflowTask(taskId);
  const refreshed = await fetchLiveCockpitSnapshot(taskId);
  return {
    ...refreshed,
    actionMessage: "创作已暂停。你可以稍后继续，已确认内容会保留。",
  };
}

export function mergeGraphRefreshIntoProjection(
  projection: CreativeCockpitProjection,
  graphs: CreativeCockpitProjection["graphs"],
  viewStates: CreativeCockpitProjection["viewStates"],
): CreativeCockpitProjection {
  return {
    ...projection,
    graphs,
    viewStates,
  };
}

export function primaryActionDisabled(input: {
  loadState: LiveLoadState;
  actionState: LiveActionState;
  projection: CreativeCockpitProjection | null;
}): boolean {
  if (input.loadState === "loading") return true;
  if (input.actionState === "in_flight") return true;
  if (!input.projection) return true;
  return false;
}

export { errorMessageOf };

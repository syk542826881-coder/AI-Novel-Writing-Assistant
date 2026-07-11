/**
 * Live API client for Phase 1 creative-workflow endpoints.
 * Used by the Phase 2.1 cockpit live path; demo fixtures remain offline-only.
 */

import { apiClient } from "./client";
import type { ApiResponse } from "@ai-novel/shared/types/api";
import type {
  CreativeViewStateDto,
  GraphProjectionDto,
  GraphViewType,
} from "@ai-novel/shared";

export interface CreativeWorkflowTaskDto {
  id: string;
  projectType: string;
  projectId: string;
  workflowId: string;
  title: string;
  status: string;
  progress: number;
  currentStage: string | null;
  currentItemKey: string | null;
  currentItemLabel: string | null;
  seedPayloadJson: string | null;
  lastError: string | null;
  checkpointType: string | null;
  checkpointSummary: string | null;
  resumeTargetJson: string | null;
  pendingManualRecovery: boolean;
  attemptCount: number;
  maxAttempts: number;
  startedAt: string | null;
  finishedAt: string | null;
  heartbeatAt: string | null;
  createdAt: string;
  updatedAt: string;
  runs?: Array<Record<string, unknown>>;
  stepRuns?: Array<Record<string, unknown>>;
  checkpoints?: Array<Record<string, unknown>>;
  events?: Array<Record<string, unknown>>;
  /** Server-resolved confirmation gate context (accepted-only facts stay separate). */
  gate?: CreativeWorkflowGateDto | null;
}

export interface CreativeWorkflowGateDto {
  stepKey: string;
  versionId: string | null;
  artifactType: string | null;
  candidates: Array<{ id: string; title?: string; summary?: string }>;
  confirmationRequired: boolean;
}

export interface CreativeWorkflowRunResult {
  task: CreativeWorkflowTaskDto | null;
  results?: Array<Record<string, unknown>>;
}

export interface CreativeWorkflowConfirmResult {
  confirmed: {
    acceptedVersionId: string | null;
    nextStepKey: string | null;
  };
  continued: CreativeWorkflowRunResult;
}

export interface CreativeWorkflowExportPackage {
  markdown: string;
  json: Record<string, unknown>;
  acceptedScriptVersionId: string;
  acceptedScriptContentHash: string;
}

function unwrapData<T>(payload: ApiResponse<T>, fallbackMessage: string): T {
  if (!payload?.success || payload.data === undefined || payload.data === null) {
    throw new Error(payload?.error || payload?.message || fallbackMessage);
  }
  return payload.data;
}

export async function startCreativeWorkflowVerticalSlice(input: {
  projectId: string;
  title: string;
  idea: string;
}): Promise<CreativeWorkflowRunResult> {
  const { data } = await apiClient.post<ApiResponse<CreativeWorkflowRunResult>>(
    `/creative-workflow/projects/${encodeURIComponent(input.projectId)}/workflows/vertical-slice`,
    { title: input.title, idea: input.idea },
  );
  return unwrapData(data, "无法启动创作任务");
}

export async function getCreativeWorkflowTask(taskId: string): Promise<CreativeWorkflowTaskDto> {
  const { data } = await apiClient.get<ApiResponse<CreativeWorkflowTaskDto>>(
    `/creative-workflow/tasks/${encodeURIComponent(taskId)}`,
  );
  return unwrapData(data, "找不到创作任务");
}

export async function resumeCreativeWorkflowTask(taskId: string): Promise<CreativeWorkflowRunResult> {
  const { data } = await apiClient.post<ApiResponse<CreativeWorkflowRunResult>>(
    `/creative-workflow/tasks/${encodeURIComponent(taskId)}/resume`,
  );
  return unwrapData(data, "无法继续创作任务");
}

export async function pauseCreativeWorkflowTask(taskId: string): Promise<CreativeWorkflowTaskDto> {
  const { data } = await apiClient.post<ApiResponse<CreativeWorkflowTaskDto>>(
    `/creative-workflow/tasks/${encodeURIComponent(taskId)}/pause`,
  );
  return unwrapData(data, "无法暂停创作任务");
}

export async function confirmCreativeWorkflowStep(input: {
  taskId: string;
  stepKey: string;
  selectedCandidateId?: string;
  versionId?: string;
  lock?: boolean;
}): Promise<CreativeWorkflowConfirmResult> {
  const { data } = await apiClient.post<ApiResponse<CreativeWorkflowConfirmResult>>(
    `/creative-workflow/tasks/${encodeURIComponent(input.taskId)}/confirm`,
    {
      stepKey: input.stepKey,
      selectedCandidateId: input.selectedCandidateId,
      versionId: input.versionId,
      lock: input.lock,
    },
  );
  return unwrapData(data, "确认失败");
}

export async function rejectCreativeWorkflowVersion(input: {
  taskId: string;
  versionId: string;
  rationale?: string;
}): Promise<Record<string, unknown>> {
  const { data } = await apiClient.post<ApiResponse<Record<string, unknown>>>(
    `/creative-workflow/tasks/${encodeURIComponent(input.taskId)}/reject`,
    {
      versionId: input.versionId,
      rationale: input.rationale,
    },
  );
  return unwrapData(data, "驳回失败");
}

export async function getCreativeWorkflowExport(
  projectId: string,
): Promise<CreativeWorkflowExportPackage> {
  const { data } = await apiClient.get<ApiResponse<CreativeWorkflowExportPackage>>(
    `/creative-workflow/projects/${encodeURIComponent(projectId)}/export`,
  );
  return unwrapData(data, "导出失败");
}

export async function getCreativeGraphProjection(
  projectId: string,
  viewType: GraphViewType,
  episode?: number | null,
): Promise<GraphProjectionDto> {
  const { data } = await apiClient.get<ApiResponse<GraphProjectionDto>>(
    `/creative-workflow/projects/${encodeURIComponent(projectId)}/graphs/${viewType}`,
    {
      params: episode != null ? { episode } : undefined,
    },
  );
  return unwrapData(data, "无法加载关系图");
}

export async function getCreativeViewState(
  projectId: string,
  viewType: GraphViewType,
): Promise<CreativeViewStateDto> {
  const { data } = await apiClient.get<ApiResponse<CreativeViewStateDto>>(
    `/creative-workflow/projects/${encodeURIComponent(projectId)}/view-state/${viewType}`,
  );
  return unwrapData(data, "无法加载视图状态");
}

export async function rebuildCreativeViewState(
  projectId: string,
  viewType: GraphViewType,
): Promise<CreativeViewStateDto> {
  const { data } = await apiClient.delete<ApiResponse<CreativeViewStateDto>>(
    `/creative-workflow/projects/${encodeURIComponent(projectId)}/view-state/${viewType}`,
  );
  return unwrapData(data, "无法重置视图状态");
}

export async function loadCreativeGraphBundle(
  projectId: string,
  episode?: number | null,
): Promise<{
  graphs: Record<GraphViewType, GraphProjectionDto>;
  viewStates: Record<GraphViewType, CreativeViewStateDto>;
}> {
  const viewTypes: GraphViewType[] = [
    "character_relationship",
    "storyworld",
    "series_structure",
  ];
  const pairs = await Promise.all(
    viewTypes.map(async (viewType) => {
      const [projection, viewState] = await Promise.all([
        getCreativeGraphProjection(projectId, viewType, episode),
        getCreativeViewState(projectId, viewType),
      ]);
      return [viewType, projection, viewState] as const;
    }),
  );

  const graphs = {} as Record<GraphViewType, GraphProjectionDto>;
  const viewStates = {} as Record<GraphViewType, CreativeViewStateDto>;
  for (const [viewType, projection, viewState] of pairs) {
    graphs[viewType] = projection;
    viewStates[viewType] = viewState;
  }
  return { graphs, viewStates };
}

/**
 * Optional live API client for Phase 1 creative workflow endpoints.
 * Phase 2 cockpit demo uses synthetic fixtures; this client is for later live wiring.
 */

import { apiClient } from "./client";
import type { ApiResponse } from "@ai-novel/shared/types/api";
import type {
  CreativeViewStateDto,
  GraphProjectionDto,
  GraphViewType,
} from "@ai-novel/shared";

export async function getCreativeWorkflowTask(taskId: string) {
  const { data } = await apiClient.get<ApiResponse<Record<string, unknown>>>(
    `/creative-workflow/tasks/${taskId}`,
  );
  return data;
}

export async function resumeCreativeWorkflowTask(taskId: string) {
  const { data } = await apiClient.post<ApiResponse<Record<string, unknown>>>(
    `/creative-workflow/tasks/${taskId}/resume`,
  );
  return data;
}

export async function pauseCreativeWorkflowTask(taskId: string) {
  const { data } = await apiClient.post<ApiResponse<Record<string, unknown>>>(
    `/creative-workflow/tasks/${taskId}/pause`,
  );
  return data;
}

export async function getCreativeGraphProjection(
  projectId: string,
  viewType: GraphViewType,
  episode?: number | null,
) {
  const { data } = await apiClient.get<ApiResponse<GraphProjectionDto>>(
    `/creative-workflow/projects/${projectId}/graphs/${viewType}`,
    {
      params: episode != null ? { episode } : undefined,
    },
  );
  return data;
}

export async function getCreativeViewState(projectId: string, viewType: GraphViewType) {
  const { data } = await apiClient.get<ApiResponse<CreativeViewStateDto>>(
    `/creative-workflow/projects/${projectId}/view-state/${viewType}`,
  );
  return data;
}

export async function rebuildCreativeViewState(projectId: string, viewType: GraphViewType) {
  const { data } = await apiClient.delete<ApiResponse<CreativeViewStateDto>>(
    `/creative-workflow/projects/${projectId}/view-state/${viewType}`,
  );
  return data;
}

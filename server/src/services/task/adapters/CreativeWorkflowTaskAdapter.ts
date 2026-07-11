import type { TaskStatus, UnifiedTaskDetail, UnifiedTaskSummary } from "@ai-novel/shared/types/task";
import { prisma } from "../../../db/prisma";
import { AppError } from "../../../middleware/errorHandler";
import {
  buildTaskRecoveryHint,
  isArchivableTaskStatus,
  normalizeFailureSummary,
} from "../taskSupport";
import { toTaskTokenUsageSummary } from "../taskTokenUsageSummary";
import {
  archiveTask as recordTaskArchive,
  getArchivedTaskIds,
  isTaskArchived,
} from "../taskArchive";
import { creativeWorkflowOrchestrator } from "../../../modules/creativeWorkflow/application/CreativeWorkflowOrchestrator";
import { creativeRuntimeService } from "../../../modules/creativeWorkflow/application/CreativeRuntimeService";

function mapStatus(status: string): TaskStatus {
  if (status === "waiting_confirmation") return "waiting_approval";
  if (status === "paused") return "paused";
  if (
    status === "queued"
    || status === "running"
    || status === "succeeded"
    || status === "failed"
    || status === "cancelled"
  ) {
    return status;
  }
  return "running";
}

export class CreativeWorkflowTaskAdapter {
  async list(input: {
    status?: TaskStatus;
    keyword?: string;
    take: number;
  }): Promise<UnifiedTaskSummary[]> {
    const archivedIds = await getArchivedTaskIds("creative_workflow");
    const statusFilter =
      input.status === "waiting_approval"
        ? "waiting_confirmation"
        : input.status === undefined
          ? undefined
          : input.status;

    const rows = await prisma.creativeWorkflowTask.findMany({
      where: {
        ...(archivedIds.length ? { id: { notIn: archivedIds } } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(input.keyword
          ? {
              OR: [
                { title: { contains: input.keyword } },
                { projectId: { contains: input.keyword } },
                { currentItemLabel: { contains: input.keyword } },
              ],
            }
          : {}),
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: input.take,
    });

    return rows.map((row) => this.toSummary(row));
  }

  async detail(id: string): Promise<UnifiedTaskDetail | null> {
    if (await isTaskArchived("creative_workflow", id)) {
      return null;
    }
    const row = await prisma.creativeWorkflowTask.findUnique({
      where: { id },
      include: {
        stepRuns: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!row) {
      return null;
    }
    const summary = this.toSummary(row);
    return {
      ...summary,
      startedAt: row.startedAt?.toISOString() ?? null,
      finishedAt: row.finishedAt?.toISOString() ?? null,
      retryCountLabel: `${row.attemptCount}/${row.maxAttempts}`,
      meta: {
        projectType: row.projectType,
        projectId: row.projectId,
        workflowId: row.workflowId,
      },
      steps: row.stepRuns.map((step) => ({
        key: step.stepKey,
        label: step.label,
        status:
          step.status === "succeeded"
            ? "succeeded" as const
            : step.status === "failed"
              ? "failed" as const
              : step.status === "cancelled"
                ? "cancelled" as const
                : step.status === "running" || step.status === "waiting_confirmation"
                  ? "running" as const
                  : "idle" as const,
        startedAt: step.startedAt?.toISOString() ?? null,
        updatedAt: step.updatedAt.toISOString(),
      })),
      failureDetails: row.lastError,
    };
  }

  async retry(id: string): Promise<UnifiedTaskDetail> {
    if (await isTaskArchived("creative_workflow", id)) {
      throw new AppError("Task not found.", 404);
    }
    await creativeWorkflowOrchestrator.resume(id);
    const detail = await this.detail(id);
    if (!detail) {
      throw new AppError("Task not found after resume.", 404);
    }
    return detail;
  }

  async cancel(id: string): Promise<UnifiedTaskDetail> {
    if (await isTaskArchived("creative_workflow", id)) {
      throw new AppError("Task not found.", 404);
    }
    await prisma.creativeWorkflowTask.update({
      where: { id },
      data: {
        status: "cancelled",
        cancelRequestedAt: new Date(),
        finishedAt: new Date(),
      },
    });
    await creativeRuntimeService.appendEvent({
      taskId: id,
      type: "task.cancelled",
      summary: "用户取消创作任务",
    });
    const detail = await this.detail(id);
    if (!detail) {
      throw new AppError("Task not found after cancel.", 404);
    }
    return detail;
  }

  async archive(id: string): Promise<UnifiedTaskDetail | null> {
    const detail = await this.detail(id);
    if (!detail) {
      return null;
    }
    if (!isArchivableTaskStatus(detail.status)) {
      throw new AppError("仅可归档已结束任务", 400);
    }
    await recordTaskArchive("creative_workflow", id);
    return detail;
  }

  private toSummary(row: {
    id: string;
    title: string;
    status: string;
    progress: number;
    currentStage: string | null;
    currentItemKey: string | null;
    currentItemLabel: string | null;
    attemptCount: number;
    maxAttempts: number;
    lastError: string | null;
    createdAt: Date;
    updatedAt: Date;
    heartbeatAt: Date | null;
    projectId: string;
    checkpointSummary: string | null;
    pendingManualRecovery: boolean;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    llmCallCount: number;
    lastTokenRecordedAt: Date | null;
  }): UnifiedTaskSummary {
    const status = mapStatus(row.status);
    return {
      id: row.id,
      kind: "creative_workflow",
      title: row.title,
      status,
      pendingManualRecovery: row.pendingManualRecovery,
      progress: row.progress,
      currentStage: row.currentStage,
      currentItemKey: row.currentItemKey,
      currentItemLabel: row.currentItemLabel,
      attemptCount: row.attemptCount,
      maxAttempts: row.maxAttempts,
      lastError: row.lastError,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      heartbeatAt: row.heartbeatAt?.toISOString() ?? null,
      ownerId: row.projectId,
      ownerLabel: row.title,
      sourceRoute: `/drama/projects/${row.projectId}/cockpit`,
      checkpointType: null,
      checkpointSummary: row.checkpointSummary,
      resumeTarget: null,
      nextActionLabel: row.currentItemLabel,
      resumeAction: status === "paused" ? "继续创作" : null,
      failureCode: status === "failed" ? "CREATIVE_WORKFLOW_FAILED" : null,
      failureSummary: status === "failed"
        ? normalizeFailureSummary(row.lastError, "创作任务失败")
        : null,
      recoveryHint: status === "failed" || status === "paused" || row.pendingManualRecovery
        ? buildTaskRecoveryHint("creative_workflow", status)
        : null,
      tokenUsage: toTaskTokenUsageSummary({
        promptTokens: row.promptTokens,
        completionTokens: row.completionTokens,
        totalTokens: row.totalTokens,
        llmCallCount: row.llmCallCount,
        lastTokenRecordedAt: row.lastTokenRecordedAt,
      }),
    };
  }
}

export const creativeWorkflowTaskAdapter = new CreativeWorkflowTaskAdapter();

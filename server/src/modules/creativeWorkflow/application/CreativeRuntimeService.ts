import { randomUUID } from "node:crypto";
import { prisma } from "../../../db/prisma";
import {
  CREATIVE_PROJECT_TYPE_DRAMA,
  CREATIVE_WORKFLOW_ID_VERTICAL_SLICE,
  VERTICAL_SLICE_STEPS,
  nextStepKey,
  stepMeta,
  type ResumeTarget,
} from "../domain/types";
import { getActiveCreativeProviderKind } from "./providers/resolveCreativeGenerationProvider";

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class CreativeRuntimeService {
  async createTask(input: {
    projectId: string;
    title: string;
    idea: string;
    seed?: Record<string, unknown>;
  }) {
    const providerKind = getActiveCreativeProviderKind();
    const task = await prisma.creativeWorkflowTask.create({
      data: {
        id: randomUUID(),
        projectType: CREATIVE_PROJECT_TYPE_DRAMA,
        projectId: input.projectId,
        workflowId: CREATIVE_WORKFLOW_ID_VERTICAL_SLICE,
        title: input.title,
        status: "queued",
        progress: 0,
        currentStage: "intent",
        currentItemKey: VERTICAL_SLICE_STEPS[0].key,
        currentItemLabel: VERTICAL_SLICE_STEPS[0].label,
        seedPayloadJson: JSON.stringify({
          idea: input.idea,
          ...(input.seed ?? {}),
        }),
        attemptCount: 0,
        maxAttempts: 3,
      },
    });

    const run = await prisma.creativeRun.create({
      data: {
        id: randomUUID(),
        taskId: task.id,
        projectType: CREATIVE_PROJECT_TYPE_DRAMA,
        projectId: input.projectId,
        runKey: "main",
        status: "queued",
        currentStepKey: VERTICAL_SLICE_STEPS[0].key,
        policyJson: JSON.stringify({
          mode: "vertical_slice",
          provider: providerKind,
          aiFirst: providerKind === "prompt_registry",
        }),
      },
    });

    await this.appendEvent({
      taskId: task.id,
      runId: run.id,
      type: "task.created",
      summary: `创建创作任务：${input.title}`,
      metadata: { projectId: input.projectId, provider: providerKind },
    });

    return { task, run };
  }

  async getTask(taskId: string) {
    return prisma.creativeWorkflowTask.findUnique({
      where: { id: taskId },
      include: {
        runs: true,
        stepRuns: { orderBy: { createdAt: "asc" } },
        checkpoints: { orderBy: { version: "desc" }, take: 5 },
        events: { orderBy: { occurredAt: "desc" }, take: 50 },
      },
    });
  }

  async getRun(runId: string) {
    return prisma.creativeRun.findUnique({
      where: { id: runId },
      include: {
        stepRuns: { orderBy: { createdAt: "asc" } },
        checkpoints: { orderBy: { version: "desc" } },
      },
    });
  }

  async pauseTask(taskId: string, reason = "user_paused") {
    const task = await prisma.creativeWorkflowTask.update({
      where: { id: taskId },
      data: {
        status: "paused",
        checkpointType: "paused",
        checkpointSummary: reason,
        heartbeatAt: new Date(),
      },
    });
    await this.appendEvent({
      taskId,
      type: "task.paused",
      summary: reason,
    });
    return task;
  }

  async markFailed(taskId: string, error: string) {
    const task = await prisma.creativeWorkflowTask.update({
      where: { id: taskId },
      data: {
        status: "failed",
        lastError: error,
        pendingManualRecovery: true,
        finishedAt: new Date(),
        heartbeatAt: new Date(),
      },
    });
    await this.appendEvent({
      taskId,
      type: "task.failed",
      severity: "error",
      summary: error,
    });
    return task;
  }

  async heartbeat(taskId: string) {
    return prisma.creativeWorkflowTask.update({
      where: { id: taskId },
      data: { heartbeatAt: new Date() },
    });
  }

  /**
   * Idempotent step start: same idempotencyKey returns existing step run.
   */
  async beginStep(input: {
    taskId: string;
    runId: string;
    projectId: string;
    stepKey: string;
    idempotencyKey: string;
    inputPayload?: Record<string, unknown>;
  }) {
    const existing = await prisma.creativeStepRun.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      return { stepRun: existing, replayed: true as const };
    }

    const meta = stepMeta(input.stepKey);
    const stepRun = await prisma.creativeStepRun.create({
      data: {
        id: randomUUID(),
        taskId: input.taskId,
        runId: input.runId,
        projectType: CREATIVE_PROJECT_TYPE_DRAMA,
        projectId: input.projectId,
        stepKey: input.stepKey,
        label: meta?.label ?? input.stepKey,
        status: "running",
        idempotencyKey: input.idempotencyKey,
        attempt: 1,
        inputJson: input.inputPayload ? JSON.stringify(input.inputPayload) : null,
        confirmationStatus: meta && "requiresConfirmation" in meta && meta.requiresConfirmation
          ? "pending"
          : "not_required",
        startedAt: new Date(),
      },
    });

    await prisma.creativeWorkflowTask.update({
      where: { id: input.taskId },
      data: {
        status: meta && "requiresConfirmation" in meta && meta.requiresConfirmation
          ? "waiting_confirmation"
          : "running",
        currentStage: meta?.stage ?? null,
        currentItemKey: input.stepKey,
        currentItemLabel: meta?.label ?? input.stepKey,
        heartbeatAt: new Date(),
        startedAt: new Date(),
        attemptCount: { increment: 0 },
      },
    });

    await prisma.creativeRun.update({
      where: { id: input.runId },
      data: {
        status: "running",
        currentStepKey: input.stepKey,
        startedAt: new Date(),
      },
    });

    await this.appendEvent({
      taskId: input.taskId,
      runId: input.runId,
      stepRunId: stepRun.id,
      type: "step.started",
      summary: `开始步骤：${meta?.label ?? input.stepKey}`,
    });

    return { stepRun, replayed: false as const };
  }

  async completeStep(input: {
    stepRunId: string;
    output?: Record<string, unknown>;
    readArtifactIds?: string[];
    writeArtifactIds?: string[];
    promptAssetKey?: string | null;
    promptVersion?: string | null;
    modelRoute?: string | null;
    tokenPrompt?: number;
    tokenCompletion?: number;
    waitingConfirmation?: boolean;
  }) {
    const stepRun = await prisma.creativeStepRun.findUnique({ where: { id: input.stepRunId } });
    if (!stepRun) throw new Error(`Step run not found: ${input.stepRunId}`);

    const finishedAt = new Date();
    const durationMs = stepRun.startedAt
      ? finishedAt.getTime() - stepRun.startedAt.getTime()
      : null;
    const status = input.waitingConfirmation ? "waiting_confirmation" : "succeeded";

    const updated = await prisma.creativeStepRun.update({
      where: { id: input.stepRunId },
      data: {
        status,
        outputJson: input.output ? JSON.stringify(input.output) : stepRun.outputJson,
        readArtifactIdsJson: JSON.stringify(input.readArtifactIds ?? []),
        writeArtifactIdsJson: JSON.stringify(input.writeArtifactIds ?? []),
        promptAssetKey: input.promptAssetKey ?? stepRun.promptAssetKey,
        promptVersion: input.promptVersion ?? stepRun.promptVersion,
        modelRoute: input.modelRoute ?? stepRun.modelRoute,
        tokenPrompt: input.tokenPrompt ?? 0,
        tokenCompletion: input.tokenCompletion ?? 0,
        tokenTotal: (input.tokenPrompt ?? 0) + (input.tokenCompletion ?? 0),
        durationMs: durationMs ?? undefined,
        finishedAt: input.waitingConfirmation ? null : finishedAt,
        confirmationStatus: input.waitingConfirmation ? "pending" : "not_required",
      },
    });

    const tokenPrompt = input.tokenPrompt ?? 0;
    const tokenCompletion = input.tokenCompletion ?? 0;
    await prisma.creativeWorkflowTask.update({
      where: { id: stepRun.taskId },
      data: {
        status: input.waitingConfirmation ? "waiting_confirmation" : "running",
        promptTokens: { increment: tokenPrompt },
        completionTokens: { increment: tokenCompletion },
        totalTokens: { increment: tokenPrompt + tokenCompletion },
        llmCallCount: { increment: tokenPrompt + tokenCompletion > 0 ? 1 : 0 },
        lastTokenRecordedAt: new Date(),
        heartbeatAt: new Date(),
      },
    });

    await this.writeCheckpoint({
      taskId: stepRun.taskId,
      runId: stepRun.runId,
      stepRunId: stepRun.id,
      stepKey: stepRun.stepKey,
      state: {
        stepKey: stepRun.stepKey,
        status,
        writeArtifactIds: input.writeArtifactIds ?? [],
      },
      summary: `完成步骤：${stepRun.label}`,
    });

    await this.appendEvent({
      taskId: stepRun.taskId,
      runId: stepRun.runId,
      stepRunId: stepRun.id,
      type: input.waitingConfirmation ? "step.waiting_confirmation" : "step.succeeded",
      summary: `${stepRun.label} ${input.waitingConfirmation ? "等待确认" : "已完成"}`,
    });

    return updated;
  }

  async failStep(stepRunId: string, error: string) {
    const stepRun = await prisma.creativeStepRun.findUnique({ where: { id: stepRunId } });
    if (!stepRun) throw new Error(`Step run not found: ${stepRunId}`);
    await prisma.creativeStepRun.update({
      where: { id: stepRunId },
      data: {
        status: "failed",
        lastError: error,
        finishedAt: new Date(),
      },
    });
    await this.markFailed(stepRun.taskId, error);
    return stepRun;
  }

  async advanceAfterConfirmation(input: {
    taskId: string;
    runId: string;
    completedStepKey: string;
  }) {
    const nxt = nextStepKey(input.completedStepKey);
    const meta = nxt ? stepMeta(nxt) : null;
    const progress = this.progressFor(input.completedStepKey);

    if (!nxt) {
      await prisma.creativeWorkflowTask.update({
        where: { id: input.taskId },
        data: {
          status: "succeeded",
          progress: 1,
          finishedAt: new Date(),
          currentItemKey: input.completedStepKey,
          heartbeatAt: new Date(),
        },
      });
      await prisma.creativeRun.update({
        where: { id: input.runId },
        data: {
          status: "succeeded",
          finishedAt: new Date(),
          currentStepKey: input.completedStepKey,
        },
      });
      await this.appendEvent({
        taskId: input.taskId,
        runId: input.runId,
        type: "task.succeeded",
        summary: "纵向切片已完成",
      });
      return { nextStepKey: null as string | null };
    }

    await prisma.creativeWorkflowTask.update({
      where: { id: input.taskId },
      data: {
        status: "running",
        progress,
        currentStage: meta?.stage ?? null,
        currentItemKey: nxt,
        currentItemLabel: meta?.label ?? nxt,
        checkpointType: "ready",
        checkpointSummary: `可从 ${meta?.label ?? nxt} 继续`,
        resumeTargetJson: JSON.stringify({
          stepKey: nxt,
          stage: meta?.stage ?? "unknown",
          reason: "after_confirmation",
        } satisfies ResumeTarget),
        heartbeatAt: new Date(),
      },
    });
    await prisma.creativeRun.update({
      where: { id: input.runId },
      data: {
        status: "running",
        currentStepKey: nxt,
        resumeCursorJson: JSON.stringify({ stepKey: nxt }),
      },
    });
    return { nextStepKey: nxt };
  }

  async writeCheckpoint(input: {
    taskId: string;
    runId?: string | null;
    stepRunId?: string | null;
    stepKey: string;
    state: Record<string, unknown>;
    summary?: string;
  }) {
    const latest = await prisma.creativeCheckpoint.findFirst({
      where: { taskId: input.taskId },
      orderBy: { version: "desc" },
    });
    const version = (latest?.version ?? 0) + 1;
    const resumeTarget: ResumeTarget = {
      stepKey: input.stepKey,
      stage: stepMeta(input.stepKey)?.stage ?? "unknown",
      reason: "checkpoint",
    };
    const checkpoint = await prisma.creativeCheckpoint.create({
      data: {
        id: randomUUID(),
        taskId: input.taskId,
        runId: input.runId ?? null,
        stepRunId: input.stepRunId ?? null,
        version,
        stepKey: input.stepKey,
        stateJson: JSON.stringify(input.state),
        summary: input.summary ?? null,
        resumeTargetJson: JSON.stringify(resumeTarget),
      },
    });
    await prisma.creativeWorkflowTask.update({
      where: { id: input.taskId },
      data: {
        checkpointType: "step",
        checkpointSummary: input.summary ?? input.stepKey,
        resumeTargetJson: JSON.stringify(resumeTarget),
      },
    });
    return checkpoint;
  }

  async appendEvent(input: {
    taskId: string;
    runId?: string | null;
    stepRunId?: string | null;
    type: string;
    summary: string;
    severity?: string;
    metadata?: Record<string, unknown>;
  }) {
    return prisma.creativeEvent.create({
      data: {
        id: randomUUID(),
        taskId: input.taskId,
        runId: input.runId ?? null,
        stepRunId: input.stepRunId ?? null,
        type: input.type,
        severity: input.severity ?? "info",
        summary: input.summary,
        metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
        occurredAt: new Date(),
      },
    });
  }

  /**
   * Resume from latest checkpoint / current item after process restart.
   */
  async resolveResumeTarget(taskId: string): Promise<ResumeTarget | null> {
    const task = await prisma.creativeWorkflowTask.findUnique({ where: { id: taskId } });
    if (!task) return null;
    if (task.resumeTargetJson) {
      return parseJson<ResumeTarget | null>(task.resumeTargetJson, null);
    }
    if (task.currentItemKey) {
      return {
        stepKey: task.currentItemKey,
        stage: task.currentStage ?? "unknown",
        reason: "current_item",
      };
    }
    const checkpoint = await prisma.creativeCheckpoint.findFirst({
      where: { taskId },
      orderBy: { version: "desc" },
    });
    if (checkpoint?.resumeTargetJson) {
      return parseJson<ResumeTarget | null>(checkpoint.resumeTargetJson, null);
    }
    return {
      stepKey: VERTICAL_SLICE_STEPS[0].key,
      stage: "intent",
      reason: "default_start",
    };
  }

  progressFor(completedStepKey: string): number {
    const idx = VERTICAL_SLICE_STEPS.findIndex((s) => s.key === completedStepKey);
    if (idx < 0) return 0;
    return Number(((idx + 1) / VERTICAL_SLICE_STEPS.length).toFixed(4));
  }

  getSeedIdea(task: { seedPayloadJson: string | null }): string {
    const seed = parseJson<{ idea?: string }>(task.seedPayloadJson, {});
    return seed.idea?.trim() || "未命名想法";
  }
}

export const creativeRuntimeService = new CreativeRuntimeService();

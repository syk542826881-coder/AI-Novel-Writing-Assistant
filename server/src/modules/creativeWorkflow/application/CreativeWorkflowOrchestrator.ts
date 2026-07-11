import { prisma } from "../../../db/prisma";
import {
  VERTICAL_SLICE_STEPS,
  nextStepKey,
  stepMeta,
} from "../domain/types";
import { creativeRuntimeService } from "./CreativeRuntimeService";
import { creativeGraphProjectionService } from "./graph/CreativeGraphProjectionService";
import {
  buildExportPackage,
  confirmStep,
  executeGenerationStep,
  rejectCurrent,
} from "./orchestration";

/**
 * Thin facade for the Phase 1 vertical-slice creative workflow.
 * Step execution, confirm gates, export, and state commit live in
 * application/orchestration/* owned modules.
 */
export class CreativeWorkflowOrchestrator {
  async startVerticalSlice(input: {
    projectId: string;
    title: string;
    idea: string;
  }) {
    // Ensure DramaProject exists for soft linkage (no FK hard-coupling).
    const existing = await prisma.dramaProject.findUnique({ where: { id: input.projectId } });
    if (!existing) {
      await prisma.dramaProject.create({
        data: {
          id: input.projectId,
          title: input.title,
          source: "original",
          sourceInput: input.idea,
          orientation: "vertical_paid",
          targetEpisodes: 3,
          status: "creative_draft",
        },
      });
    }

    const { task, run } = await creativeRuntimeService.createTask({
      projectId: input.projectId,
      title: input.title,
      idea: input.idea,
    });
    return { task, run };
  }

  /**
   * Run auto steps until a confirmation gate or completion.
   * Safe to call after resume; uses idempotency keys per step attempt.
   */
  async runUntilGateOrDone(taskId: string, options?: { maxSteps?: number }) {
    const task = await creativeRuntimeService.getTask(taskId);
    if (!task) throw new Error(`Task not found: ${taskId}`);
    const run = task.runs.find((r) => r.runKey === "main") ?? task.runs[0];
    if (!run) throw new Error(`Run not found for task ${taskId}`);

    let guard = 0;
    const maxSteps = options?.maxSteps ?? 20;
    const results: Array<Record<string, unknown>> = [];

    while (guard < maxSteps) {
      guard += 1;
      await creativeRuntimeService.heartbeat(taskId);

      const fresh = await creativeRuntimeService.getTask(taskId);
      if (!fresh) break;
      if (["succeeded", "failed", "cancelled", "paused"].includes(fresh.status)) {
        break;
      }
      if (fresh.status === "waiting_confirmation") {
        break;
      }

      const stepKey = fresh.currentItemKey ?? VERTICAL_SLICE_STEPS[0].key;
      const meta = stepMeta(stepKey);
      if (meta && "requiresConfirmation" in meta && meta.requiresConfirmation) {
        await prisma.creativeWorkflowTask.update({
          where: { id: taskId },
          data: {
            status: "waiting_confirmation",
            checkpointSummary: `等待确认：${meta.label}`,
          },
        });
        results.push({ stepKey, status: "waiting_confirmation" });
        break;
      }

      const stepResult = await executeGenerationStep({
        taskId,
        runId: run.id,
        projectId: fresh.projectId,
        stepKey,
      });
      results.push(stepResult);

      if (stepResult.status === "waiting_confirmation") break;
      if (stepResult.status === "failed") break;

      const nxt = nextStepKey(stepKey);
      if (!nxt) {
        await creativeRuntimeService.advanceAfterConfirmation({
          taskId,
          runId: run.id,
          completedStepKey: stepKey,
        });
        break;
      }
      const nxtMeta = stepMeta(nxt);
      await prisma.creativeWorkflowTask.update({
        where: { id: taskId },
        data: {
          status: nxtMeta && "requiresConfirmation" in nxtMeta && nxtMeta.requiresConfirmation
            ? "waiting_confirmation"
            : "running",
          currentStage: nxtMeta?.stage ?? null,
          currentItemKey: nxt,
          currentItemLabel: nxtMeta?.label ?? nxt,
          progress: creativeRuntimeService.progressFor(stepKey),
          resumeTargetJson: JSON.stringify({
            stepKey: nxt,
            stage: nxtMeta?.stage ?? "unknown",
            reason: "auto_advance",
          }),
          heartbeatAt: new Date(),
        },
      });
      await prisma.creativeRun.update({
        where: { id: run.id },
        data: { currentStepKey: nxt, status: "running" },
      });
    }

    const finalTask = await creativeRuntimeService.getTask(taskId);
    return { task: finalTask, results };
  }

  async executeGenerationStep(input: {
    taskId: string;
    runId: string;
    projectId: string;
    stepKey: string;
  }) {
    return executeGenerationStep(input);
  }

  async confirmStep(input: {
    taskId: string;
    stepKey: string;
    selectedCandidateId?: string | null;
    versionId?: string | null;
    lock?: boolean;
  }) {
    return confirmStep(input);
  }

  async rejectCurrent(input: {
    taskId: string;
    versionId: string;
    rationale?: string;
  }) {
    return rejectCurrent(input);
  }

  /**
   * Simulate process restart: reload task and continue from resume target.
   */
  async resume(taskId: string) {
    const target = await creativeRuntimeService.resolveResumeTarget(taskId);
    if (!target) throw new Error("No resume target");
    const task = await prisma.creativeWorkflowTask.findUnique({ where: { id: taskId } });
    if (!task) throw new Error(`Task not found: ${taskId}`);

    if (task.status === "failed" || task.status === "paused" || task.status === "waiting_confirmation") {
      if (task.status !== "waiting_confirmation") {
        await prisma.creativeWorkflowTask.update({
          where: { id: taskId },
          data: {
            status: "running",
            pendingManualRecovery: false,
            lastError: null,
            finishedAt: null,
            heartbeatAt: new Date(),
          },
        });
      }
    }

    await creativeRuntimeService.appendEvent({
      taskId,
      type: "task.resumed",
      summary: `从 ${target.stepKey} 恢复`,
      metadata: target as unknown as Record<string, unknown>,
    });

    return this.runUntilGateOrDone(taskId);
  }

  async buildExportPackage(projectId: string) {
    return buildExportPackage(projectId);
  }

  async getGraph(
    projectId: string,
    viewType: "character_relationship" | "storyworld" | "series_structure",
    episodeSnapshot?: number | null,
  ) {
    return creativeGraphProjectionService.project({ projectId, viewType, episodeSnapshot });
  }
}

export const creativeWorkflowOrchestrator = new CreativeWorkflowOrchestrator();

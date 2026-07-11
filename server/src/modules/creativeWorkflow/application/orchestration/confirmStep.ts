import { prisma } from "../../../../db/prisma";
import { ARTIFACT_TYPES, stepMeta } from "../../domain/types";
import { creativeArtifactService } from "../CreativeArtifactService";
import { creativeRuntimeService } from "../CreativeRuntimeService";
import { materializePromises, materializeRelationships } from "./materializeContinuity";

export function stableKeyForConfirm(stepKey: string): string {
  switch (stepKey) {
    case "characters.accept":
      return creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.characterGraph);
    case "series.accept":
      return creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeMap);
    case "episode.accept":
      return creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeScript, "1");
    default:
      return stepKey;
  }
}

/**
 * User confirmation gates: story/characters/series/episode accept.
 */
export async function confirmStep(input: {
  taskId: string;
  stepKey: string;
  selectedCandidateId?: string | null;
  versionId?: string | null;
  lock?: boolean;
}) {
  const task = await creativeRuntimeService.getTask(input.taskId);
  if (!task) throw new Error(`Task not found: ${input.taskId}`);
  const run = task.runs.find((r) => r.runKey === "main") ?? task.runs[0];
  if (!run) throw new Error("Run not found");
  const meta = stepMeta(input.stepKey);
  if (!meta || !("requiresConfirmation" in meta) || !meta.requiresConfirmation) {
    throw new Error(`Step is not a confirmation gate: ${input.stepKey}`);
  }
  if (task.status !== "waiting_confirmation" || task.currentItemKey !== input.stepKey) {
    throw new Error(`Confirmation is not currently available for ${input.stepKey}`);
  }

  let acceptedVersionId = input.versionId ?? null;

  if (input.stepKey === "story.accept") {
    const candidateArtifact = await prisma.creativeArtifact.findUnique({
      where: {
        projectType_projectId_stableKey: {
          projectType: "drama",
          projectId: task.projectId,
          stableKey: creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.storyKernelCandidates),
        },
      },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } },
    });
    const latest = candidateArtifact?.versions[0];
    if (!latest) throw new Error("Story candidates not found");
    const content = creativeArtifactService.getContent(latest);
    const list = (content.candidates as Array<Record<string, unknown>>) ?? [];
    const selected =
      list.find((c) => c.id === input.selectedCandidateId) ?? list[0];
    if (!selected) throw new Error("No story candidate available");

    const { version } = await creativeArtifactService.createVersion({
      projectId: task.projectId,
      artifactType: ARTIFACT_TYPES.storyKernel,
      stableKey: creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.storyKernel),
      content: {
        artifactType: ARTIFACT_TYPES.storyKernel,
        selectedId: selected.id,
        kernel: selected,
      },
      source: "user",
      status: "accepted",
      dependsOnVersionIds: [latest.id],
      title: String(selected.title ?? "StoryKernel"),
    });
    await creativeArtifactService.acceptVersion({
      projectId: task.projectId,
      taskId: task.id,
      versionId: version.id,
      lock: input.lock,
      rationale: `selected:${String(selected.id)}`,
    });
    await creativeArtifactService.acceptVersion({
      projectId: task.projectId,
      taskId: task.id,
      versionId: latest.id,
      rationale: "candidates_reviewed",
    });
    acceptedVersionId = version.id;
  } else {
    const stableKey = stableKeyForConfirm(input.stepKey);
    const artifact = await prisma.creativeArtifact.findUnique({
      where: {
        projectType_projectId_stableKey: {
          projectType: "drama",
          projectId: task.projectId,
          stableKey,
        },
      },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } },
    });
    if (!artifact) throw new Error(`No artifact to accept for ${input.stepKey}`);
    const version = input.versionId
      ? await prisma.creativeArtifactVersion.findFirst({
        where: { id: input.versionId, artifactId: artifact.id },
      })
      : artifact?.versions[0];
    if (!version) throw new Error(`No version to accept for ${input.stepKey}`);
    await creativeArtifactService.acceptVersion({
      projectId: task.projectId,
      taskId: task.id,
      versionId: version.id,
      lock: input.lock,
    });
    acceptedVersionId = version.id;

    if (input.stepKey === "characters.accept") {
      await materializeRelationships(
        task.projectId,
        version.id,
        creativeArtifactService.getContent(version),
      );
    }
    if (input.stepKey === "series.accept") {
      await materializePromises(
        task.projectId,
        version.id,
        creativeArtifactService.getContent(version),
      );
    }

    const confirmIdempotency = `${task.id}:${input.stepKey}:v1`;
    const existing = await prisma.creativeStepRun.findUnique({
      where: { idempotencyKey: confirmIdempotency },
    });
    if (!existing) {
      const begun = await creativeRuntimeService.beginStep({
        taskId: task.id,
        runId: run.id,
        projectId: task.projectId,
        stepKey: input.stepKey,
        idempotencyKey: confirmIdempotency,
      });
      await creativeRuntimeService.completeStep({
        stepRunId: begun.stepRun.id,
        output: { acceptedVersionId },
        writeArtifactIds: acceptedVersionId ? [acceptedVersionId] : [],
      });
    } else if (existing.status !== "succeeded") {
      await creativeRuntimeService.completeStep({
        stepRunId: existing.id,
        output: { acceptedVersionId },
        writeArtifactIds: acceptedVersionId ? [acceptedVersionId] : [],
      });
    }
  }

  if (input.stepKey === "story.accept") {
    const confirmIdempotency = `${task.id}:${input.stepKey}:v1`;
    const begun = await creativeRuntimeService.beginStep({
      taskId: task.id,
      runId: run.id,
      projectId: task.projectId,
      stepKey: input.stepKey,
      idempotencyKey: confirmIdempotency,
    });
    if (!begun.replayed || begun.stepRun.status !== "succeeded") {
      await creativeRuntimeService.completeStep({
        stepRunId: begun.stepRun.id,
        output: { acceptedVersionId },
        writeArtifactIds: acceptedVersionId ? [acceptedVersionId] : [],
      });
    }
  }

  const advanced = await creativeRuntimeService.advanceAfterConfirmation({
    taskId: task.id,
    runId: run.id,
    completedStepKey: input.stepKey,
  });

  return {
    acceptedVersionId,
    nextStepKey: advanced.nextStepKey,
  };
}

export async function rejectCurrent(input: {
  taskId: string;
  versionId: string;
  rationale?: string;
}) {
  const task = await prisma.creativeWorkflowTask.findUnique({ where: { id: input.taskId } });
  if (!task) throw new Error(`Task not found: ${input.taskId}`);
  return creativeArtifactService.rejectVersion({
    projectId: task.projectId,
    taskId: task.id,
    versionId: input.versionId,
    rationale: input.rationale ?? null,
  });
}

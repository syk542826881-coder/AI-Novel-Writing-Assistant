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
 * Dual-accept gate for episode.accept:
 * - EpisodeScript ready_for_review (not stale)
 * - Bound StateDelta ready_for_review depending on that script (not stale)
 * Single user confirmation accepts both in one atomic transaction.
 */
async function acceptEpisodeScriptAndStateDelta(input: {
  projectId: string;
  taskId: string;
  versionId?: string | null;
  lock?: boolean;
}): Promise<{ scriptVersionId: string; stateDeltaVersionId: string }> {
  const scriptStableKey = creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeScript, "1");
  const scriptArtifact = await prisma.creativeArtifact.findUnique({
    where: {
      projectType_projectId_stableKey: {
        projectType: "drama",
        projectId: input.projectId,
        stableKey: scriptStableKey,
      },
    },
    include: { versions: { orderBy: { version: "desc" }, take: 5 } },
  });
  if (!scriptArtifact) {
    throw new Error("episode.accept blocked: EpisodeScript artifact missing (fail-closed).");
  }

  const scriptVersion = input.versionId
    ? await prisma.creativeArtifactVersion.findFirst({
      where: { id: input.versionId, artifactId: scriptArtifact.id },
    })
    : scriptArtifact.versions.find((v) =>
      v.status === "ready_for_review" || v.status === "candidate",
    ) ?? scriptArtifact.versions[0];

  if (!scriptVersion) {
    throw new Error("episode.accept blocked: no EpisodeScript version to accept (fail-closed).");
  }
  if (
    scriptVersion.status === "stale"
    || scriptVersion.status === "rejected"
    || scriptVersion.status === "failed"
    || scriptVersion.status === "superseded"
  ) {
    throw new Error(
      `episode.accept blocked: EpisodeScript version is ${scriptVersion.status} (fail-closed).`,
    );
  }

  const deltaStableKey = creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.stateDelta, "1");
  const deltaArtifact = await prisma.creativeArtifact.findUnique({
    where: {
      projectType_projectId_stableKey: {
        projectType: "drama",
        projectId: input.projectId,
        stableKey: deltaStableKey,
      },
    },
    include: { versions: { orderBy: { version: "desc" }, take: 5 } },
  });
  if (!deltaArtifact) {
    throw new Error(
      "episode.accept blocked: StateDelta candidate missing — complete state extraction first (fail-closed).",
    );
  }

  // Prefer a non-stale delta that depends on this script version.
  let stateDeltaVersion = null as typeof deltaArtifact.versions[number] | null;
  for (const candidate of deltaArtifact.versions) {
    if (
      candidate.status === "stale"
      || candidate.status === "rejected"
      || candidate.status === "failed"
      || candidate.status === "superseded"
    ) {
      continue;
    }
    const bound = await prisma.creativeDependency.findFirst({
      where: {
        fromVersionId: candidate.id,
        toVersionId: scriptVersion.id,
      },
    });
    if (bound) {
      stateDeltaVersion = candidate;
      break;
    }
  }

  if (!stateDeltaVersion) {
    throw new Error(
      "episode.accept blocked: no non-stale StateDelta bound to the EpisodeScript version (fail-closed).",
    );
  }

  if (
    stateDeltaVersion.status !== "ready_for_review"
    && stateDeltaVersion.status !== "candidate"
    && stateDeltaVersion.status !== "accepted"
    && stateDeltaVersion.status !== "locked"
  ) {
    throw new Error(
      `episode.accept blocked: StateDelta status ${stateDeltaVersion.status} is not reviewable (fail-closed).`,
    );
  }

  // Atomic dual-accept: never call acceptVersion twice in sequence.
  await creativeArtifactService.acceptVersionsAtomically({
    projectId: input.projectId,
    taskId: input.taskId,
    items: [
      {
        versionId: scriptVersion.id,
        lock: input.lock,
        rationale: "episode.accept:script",
      },
      {
        versionId: stateDeltaVersion.id,
        lock: input.lock,
        rationale: `episode.accept:state_delta:bound_to:${scriptVersion.id}`,
      },
    ],
  });

  return {
    scriptVersionId: scriptVersion.id,
    stateDeltaVersionId: stateDeltaVersion.id,
  };
}

/**
 * User confirmation gates: story/characters/series/episode accept.
 * episode.accept dual-accepts EpisodeScript + bound StateDelta.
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
  let secondaryAcceptedVersionId: string | null = null;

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
  } else if (input.stepKey === "episode.accept") {
    const dual = await acceptEpisodeScriptAndStateDelta({
      projectId: task.projectId,
      taskId: task.id,
      versionId: input.versionId,
      lock: input.lock,
    });
    acceptedVersionId = dual.scriptVersionId;
    secondaryAcceptedVersionId = dual.stateDeltaVersionId;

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
        output: {
          acceptedVersionId,
          stateDeltaVersionId: secondaryAcceptedVersionId,
          dualAccept: true,
        },
        writeArtifactIds: [acceptedVersionId, secondaryAcceptedVersionId].filter(Boolean) as string[],
      });
    } else if (existing.status !== "succeeded") {
      await creativeRuntimeService.completeStep({
        stepRunId: existing.id,
        output: {
          acceptedVersionId,
          stateDeltaVersionId: secondaryAcceptedVersionId,
          dualAccept: true,
        },
        writeArtifactIds: [acceptedVersionId, secondaryAcceptedVersionId].filter(Boolean) as string[],
      });
    }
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
    stateDeltaVersionId: secondaryAcceptedVersionId,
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

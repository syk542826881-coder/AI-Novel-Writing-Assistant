import { randomUUID } from "node:crypto";
import { prisma } from "../../../../db/prisma";
import { ARTIFACT_TYPES } from "../../domain/types";
import { creativeArtifactService } from "../CreativeArtifactService";
import { creativeRuntimeService } from "../CreativeRuntimeService";
import { deterministicCreativeProvider } from "../providers/DeterministicCreativeProvider";

/**
 * Commit formal story state only after accepted script + accept decision exist.
 */
export async function executeCommitStateStep(input: {
  taskId: string;
  runId: string;
  projectId: string;
  stepRunId: string;
  idea: string;
}) {
  const script = await creativeArtifactService.getAcceptedVersion(
    input.projectId,
    creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeScript, "1"),
  );
  if (!script || (script.status !== "accepted" && script.status !== "locked")) {
    throw new Error("State commit blocked: episode script not accepted.");
  }

  const acceptDecision = await prisma.creativeWorkflowDecision.findFirst({
    where: {
      projectId: input.projectId,
      artifactVersionId: script.id,
      decisionType: { in: ["accept", "lock"] },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!acceptDecision) {
    throw new Error("State commit blocked: missing accept decision for script version.");
  }

  const generated = deterministicCreativeProvider.generate({
    stepKey: "episode.commit_state",
    projectId: input.projectId,
    idea: input.idea,
    episodeOrder: 1,
  });
  const { artifact, version } = await creativeArtifactService.createVersion({
    projectId: input.projectId,
    artifactType: ARTIFACT_TYPES.stateDelta,
    stableKey: creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.stateDelta, "1"),
    content: generated.content,
    source: "ai",
    status: "accepted",
    sourceStepRunId: input.stepRunId,
    dependsOnVersionIds: [script.id],
    promptAssetKey: generated.promptAssetKey,
    promptVersion: generated.promptVersion,
    modelRoute: generated.modelRoute,
    title: "StateDelta",
  });

  const entries = (generated.content.entries as Array<Record<string, unknown>>) ?? [];
  for (const entry of entries) {
    await prisma.dramaStateEntry.create({
      data: {
        id: randomUUID(),
        projectId: input.projectId,
        category: String(entry.category),
        subjectType: String(entry.subjectType),
        subjectId: String(entry.subjectId),
        key: String(entry.key),
        valueJson: JSON.stringify(entry.value ?? {}),
        status: "accepted",
        validFromEpisode: 1,
        sourceArtifactVersionId: script.id,
        decisionId: acceptDecision.id,
      },
    });
  }

  const promiseUpdates = (generated.content.promiseUpdates as Array<Record<string, unknown>>) ?? [];
  for (const update of promiseUpdates) {
    await prisma.dramaPromise.updateMany({
      where: {
        projectId: input.projectId,
        promiseKey: String(update.promiseKey),
      },
      data: {
        status: String(update.status ?? "open"),
        setupEpisode: update.setupEpisode == null ? undefined : Number(update.setupEpisode),
        sourceArtifactVersionId: script.id,
      },
    });
  }

  await creativeArtifactService.recordDecision({
    projectId: input.projectId,
    taskId: input.taskId,
    decisionType: "state_commit",
    artifactId: artifact.id,
    artifactVersionId: version.id,
    rationale: `committed_from_script:${script.id}`,
    payload: {
      scriptVersionId: script.id,
      acceptDecisionId: acceptDecision.id,
    },
  });

  await creativeRuntimeService.completeStep({
    stepRunId: input.stepRunId,
    output: {
      stateDeltaVersionId: version.id,
      scriptVersionId: script.id,
      acceptDecisionId: acceptDecision.id,
    },
    writeArtifactIds: [version.id],
    readArtifactIds: [script.id],
    tokenPrompt: generated.tokenPrompt,
    tokenCompletion: generated.tokenCompletion,
    promptAssetKey: generated.promptAssetKey,
    promptVersion: generated.promptVersion,
    modelRoute: generated.modelRoute,
  });

  return {
    stepKey: "episode.commit_state",
    status: "succeeded",
    stepRunId: input.stepRunId,
    versionId: version.id,
    writeArtifactIds: [version.id],
  };
}

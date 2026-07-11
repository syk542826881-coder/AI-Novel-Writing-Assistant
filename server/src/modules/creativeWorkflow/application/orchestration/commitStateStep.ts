/**
 * Local-only materialization of already accepted/locked StateDelta.
 * Never calls a generation provider. Fail-closed if script/delta not accepted
 * or dependency/status is invalid.
 */

import { randomUUID } from "node:crypto";
import { prisma } from "../../../../db/prisma";
import { ARTIFACT_TYPES } from "../../domain/types";
import { creativeArtifactService } from "../CreativeArtifactService";
import { creativeRuntimeService } from "../CreativeRuntimeService";

/**
 * Commit formal story state only after accepted script + accepted StateDelta exist.
 * StateDelta must have been generated as ready_for_review before episode.accept
 * and accepted together with the script at the confirmation gate.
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

  const stateDelta = await creativeArtifactService.getAcceptedVersion(
    input.projectId,
    creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.stateDelta, "1"),
  );
  if (!stateDelta || (stateDelta.status !== "accepted" && stateDelta.status !== "locked")) {
    throw new Error("State commit blocked: StateDelta not accepted (must pass episode.accept first).");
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

  const deltaAcceptDecision = await prisma.creativeWorkflowDecision.findFirst({
    where: {
      projectId: input.projectId,
      artifactVersionId: stateDelta.id,
      decisionType: { in: ["accept", "lock"] },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!deltaAcceptDecision) {
    throw new Error("State commit blocked: missing accept decision for StateDelta version.");
  }

  // Dependency correctness: StateDelta must depend on the accepted script version.
  const dep = await prisma.creativeDependency.findFirst({
    where: {
      fromVersionId: stateDelta.id,
      toVersionId: script.id,
    },
  });
  if (!dep) {
    throw new Error(
      "State commit blocked: accepted StateDelta is not bound to the accepted EpisodeScript (fail-closed).",
    );
  }

  const content = creativeArtifactService.getContent(stateDelta);
  if (String(content.artifactType) !== ARTIFACT_TYPES.stateDelta) {
    throw new Error(
      `State commit blocked: expected StateDelta artifact, got ${String(content.artifactType)} (fail-closed).`,
    );
  }

  const entries = (content.entries as Array<Record<string, unknown>>) ?? [];
  if (entries.length === 0) {
    throw new Error("State commit blocked: accepted StateDelta has no entries (fail-closed).");
  }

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

  const promiseUpdates = (content.promiseUpdates as Array<Record<string, unknown>>) ?? [];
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
    artifactId: stateDelta.artifactId,
    artifactVersionId: stateDelta.id,
    rationale: `materialized_from_accepted_delta:${stateDelta.id}:script:${script.id}`,
    payload: {
      scriptVersionId: script.id,
      stateDeltaVersionId: stateDelta.id,
      acceptDecisionId: acceptDecision.id,
      deltaAcceptDecisionId: deltaAcceptDecision.id,
      mode: "local_materialize",
    },
  });

  await creativeRuntimeService.completeStep({
    stepRunId: input.stepRunId,
    output: {
      stateDeltaVersionId: stateDelta.id,
      scriptVersionId: script.id,
      acceptDecisionId: acceptDecision.id,
      mode: "local_materialize",
    },
    writeArtifactIds: [stateDelta.id],
    readArtifactIds: [script.id, stateDelta.id],
    tokenPrompt: 0,
    tokenCompletion: 0,
    promptAssetKey: stateDelta.promptAssetKey,
    promptVersion: stateDelta.promptVersion,
    modelRoute: "local/materialize",
  });

  return {
    stepKey: "episode.commit_state",
    status: "succeeded",
    stepRunId: input.stepRunId,
    versionId: stateDelta.id,
    writeArtifactIds: [stateDelta.id],
  };
}

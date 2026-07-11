import { prisma } from "../../../../db/prisma";
import { creativeArtifactService } from "../CreativeArtifactService";
import { creativeRuntimeService } from "../CreativeRuntimeService";
import { assembleCreativePromptContext } from "../providers/assembleCreativePromptContext";
import { getCreativeGenerationProvider } from "../providers/resolveCreativeGenerationProvider";
import { executeCommitStateStep } from "./commitStateStep";
import { executeExportBuildStep } from "./exportPackage";
import { parseJson } from "./parseJson";
import { resolveUpstreamVersionIds } from "./resolveUpstreamVersions";

/**
 * Execute a non-confirmation generation step (or export/commit special steps).
 * Live default uses Prompt Registry provider; deterministic only when explicitly configured.
 * Failures fail-closed with recoverable task/step semantics (no fake success content).
 * episode.commit_state is local materialize only (no provider).
 */
export async function executeGenerationStep(input: {
  taskId: string;
  runId: string;
  projectId: string;
  stepKey: string;
}) {
  const task = await prisma.creativeWorkflowTask.findUnique({ where: { id: input.taskId } });
  if (!task) throw new Error(`Task not found: ${input.taskId}`);
  const idea = creativeRuntimeService.getSeedIdea(task);
  const idempotencyKey = `${input.taskId}:${input.stepKey}:v1`;

  const { stepRun, replayed } = await creativeRuntimeService.beginStep({
    taskId: input.taskId,
    runId: input.runId,
    projectId: input.projectId,
    stepKey: input.stepKey,
    idempotencyKey,
    inputPayload: { idea },
  });

  if (replayed && (stepRun.status === "succeeded" || stepRun.status === "waiting_confirmation")) {
    return {
      stepKey: input.stepKey,
      status: stepRun.status,
      stepRunId: stepRun.id,
      replayed: true,
      writeArtifactIds: parseJson<string[]>(stepRun.writeArtifactIdsJson, []),
    };
  }

  try {
    // Pure local post-processing — never route through LLM providers.
    if (input.stepKey === "export.build") {
      return await executeExportBuildStep({ ...input, stepRunId: stepRun.id, idea });
    }
    if (input.stepKey === "episode.commit_state") {
      return await executeCommitStateStep({ ...input, stepRunId: stepRun.id, idea });
    }

    const dependsOn = await resolveUpstreamVersionIds(input.projectId, input.stepKey);
    const promptContext = await assembleCreativePromptContext({
      projectId: input.projectId,
      stepKey: input.stepKey,
      idea,
      episodeOrder: 1,
    });

    const provider = getCreativeGenerationProvider();
    const generated = await provider.generate({
      stepKey: input.stepKey,
      projectId: input.projectId,
      idea,
      episodeOrder: 1,
      taskId: input.taskId,
      acceptedStoryTitle: promptContext.acceptedStoryTitle,
      promptContext,
    });

    const artifactType = String(generated.content.artifactType ?? "Unknown");
    const needsEpisodeScope = [
      "EpisodeContract",
      "ScenePlan",
      "EpisodeScript",
      "CreativeFeedback",
      "StateDelta",
      "ExportPackage",
    ].includes(artifactType) || input.stepKey.startsWith("episode.");
    const stableKey = creativeArtifactService.stableKeyFor(
      artifactType,
      needsEpisodeScope ? "1" : undefined,
    );

    const { artifact, version } = await creativeArtifactService.createVersion({
      projectId: input.projectId,
      artifactType,
      stableKey,
      content: generated.content,
      contentText: generated.contentText ?? null,
      source: "ai",
      status: "ready_for_review",
      promptAssetKey: generated.promptAssetKey,
      promptVersion: generated.promptVersion,
      modelRoute: generated.modelRoute,
      sourceStepRunId: stepRun.id,
      dependsOnVersionIds: dependsOn,
      title: artifactType,
    });

    await creativeRuntimeService.completeStep({
      stepRunId: stepRun.id,
      output: {
        artifactId: artifact.id,
        versionId: version.id,
        artifactType,
        providerKind: provider.kind,
        upstreamVersionIds: dependsOn,
      },
      writeArtifactIds: [version.id],
      readArtifactIds: dependsOn,
      promptAssetKey: generated.promptAssetKey,
      promptVersion: generated.promptVersion,
      modelRoute: generated.modelRoute,
      tokenPrompt: generated.tokenPrompt,
      tokenCompletion: generated.tokenCompletion,
    });

    return {
      stepKey: input.stepKey,
      status: "succeeded",
      stepRunId: stepRun.id,
      replayed: false,
      artifactId: artifact.id,
      versionId: version.id,
      writeArtifactIds: [version.id],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await creativeRuntimeService.failStep(stepRun.id, message);
    return {
      stepKey: input.stepKey,
      status: "failed",
      stepRunId: stepRun.id,
      error: message,
    };
  }
}

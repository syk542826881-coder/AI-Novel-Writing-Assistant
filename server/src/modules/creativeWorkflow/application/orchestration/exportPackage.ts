import { ARTIFACT_TYPES } from "../../domain/types";
import { creativeArtifactService } from "../CreativeArtifactService";
import { creativeRuntimeService } from "../CreativeRuntimeService";

export function scriptToMarkdown(content: Record<string, unknown>): string {
  const title = String(content.title ?? "剧本");
  const scenes = (content.scenes as Array<Record<string, unknown>>) ?? [];
  const lines = [`# ${title}`, ""];
  for (const scene of scenes) {
    lines.push(`## ${String(scene.heading ?? scene.order)}`);
    if (scene.action) lines.push(String(scene.action));
    const dialogue = (scene.dialogue as Array<Record<string, unknown>>) ?? [];
    for (const d of dialogue) {
      lines.push(`${String(d.character)}：${String(d.line)}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * Build Markdown + JSON export package from the same accepted script version.
 */
export async function buildExportPackage(projectId: string) {
  const script = await creativeArtifactService.getAcceptedVersion(
    projectId,
    creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeScript, "1"),
  );
  if (!script) {
    throw new Error("No accepted episode script; refuse to export.");
  }
  const intent = await creativeArtifactService.getAcceptedVersion(
    projectId,
    creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.projectIntent),
  );
  const kernel = await creativeArtifactService.getAcceptedVersion(
    projectId,
    creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.storyKernel),
  );
  const markdown = script.contentText
    ?? scriptToMarkdown(creativeArtifactService.getContent(script));
  const jsonPackage = {
    schemaVersion: "drama.export.v1",
    projectId,
    exportedAt: new Date().toISOString(),
    sourceVersions: {
      scriptVersionId: script.id,
      scriptContentHash: script.contentHash,
      intentVersionId: intent?.id ?? null,
      storyKernelVersionId: kernel?.id ?? null,
    },
    script: creativeArtifactService.getContent(script),
    storyKernel: kernel ? creativeArtifactService.getContent(kernel) : null,
    projectIntent: intent ? creativeArtifactService.getContent(intent) : null,
  };

  return {
    markdown,
    json: jsonPackage,
    acceptedScriptVersionId: script.id,
    acceptedScriptContentHash: script.contentHash,
  };
}

/** Persist export package artifact as the export.build step. */
export async function executeExportBuildStep(input: {
  taskId: string;
  runId: string;
  projectId: string;
  stepRunId: string;
  idea: string;
}) {
  const pkg = await buildExportPackage(input.projectId);
  const { artifact, version } = await creativeArtifactService.createVersion({
    projectId: input.projectId,
    artifactType: ARTIFACT_TYPES.exportPackage,
    stableKey: creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.exportPackage),
    content: {
      artifactType: ARTIFACT_TYPES.exportPackage,
      acceptedScriptVersionId: pkg.acceptedScriptVersionId,
      acceptedScriptContentHash: pkg.acceptedScriptContentHash,
      markdown: pkg.markdown,
      json: pkg.json,
    },
    contentText: pkg.markdown,
    source: "ai",
    status: "accepted",
    dependsOnVersionIds: [pkg.acceptedScriptVersionId],
    title: "ExportPackage",
  });
  await creativeArtifactService.acceptVersion({
    projectId: input.projectId,
    taskId: input.taskId,
    versionId: version.id,
  });
  await creativeRuntimeService.completeStep({
    stepRunId: input.stepRunId,
    output: {
      artifactId: artifact.id,
      versionId: version.id,
      acceptedScriptVersionId: pkg.acceptedScriptVersionId,
    },
    writeArtifactIds: [version.id],
    readArtifactIds: [pkg.acceptedScriptVersionId],
    tokenPrompt: 10,
    tokenCompletion: 20,
  });
  await creativeRuntimeService.advanceAfterConfirmation({
    taskId: input.taskId,
    runId: input.runId,
    completedStepKey: "export.build",
  });
  return {
    stepKey: "export.build",
    status: "succeeded",
    stepRunId: input.stepRunId,
    versionId: version.id,
    writeArtifactIds: [version.id],
  };
}

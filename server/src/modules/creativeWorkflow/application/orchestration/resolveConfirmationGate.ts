/**
 * Resolve confirmation-gate context for cockpit live path.
 * Never treats candidates as accepted facts — only exposes review metadata.
 */

import { prisma } from "../../../../db/prisma";
import { ARTIFACT_TYPES, stepMeta } from "../../domain/types";
import { creativeArtifactService } from "../CreativeArtifactService";
import { stableKeyForConfirm } from "./confirmStep";

export interface ConfirmationGateDto {
  stepKey: string;
  versionId: string | null;
  artifactType: string | null;
  candidates: Array<{ id: string; title?: string; summary?: string }>;
  confirmationRequired: boolean;
}

function parseContent(version: { contentJson: string | null }): Record<string, unknown> {
  if (!version.contentJson) return {};
  return creativeArtifactService.getContent({ contentJson: version.contentJson });
}

/**
 * Build gate DTO for a task waiting confirmation. Returns null when not at a gate.
 */
export async function resolveConfirmationGate(input: {
  projectId: string;
  status: string;
  currentItemKey: string | null;
}): Promise<ConfirmationGateDto | null> {
  if (input.status !== "waiting_confirmation" || !input.currentItemKey) {
    return null;
  }
  const meta = stepMeta(input.currentItemKey);
  if (!meta || !("requiresConfirmation" in meta) || !meta.requiresConfirmation) {
    return {
      stepKey: input.currentItemKey,
      versionId: null,
      artifactType: null,
      candidates: [],
      confirmationRequired: true,
    };
  }

  if (input.currentItemKey === "story.accept") {
    const candidateArtifact = await prisma.creativeArtifact.findUnique({
      where: {
        projectType_projectId_stableKey: {
          projectType: "drama",
          projectId: input.projectId,
          stableKey: creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.storyKernelCandidates),
        },
      },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } },
    });
    const latest = candidateArtifact?.versions[0] ?? null;
    const content = latest ? parseContent(latest) : {};
    const list = (content.candidates as Array<Record<string, unknown>>) ?? [];
    return {
      stepKey: input.currentItemKey,
      versionId: latest?.id ?? null,
      artifactType: ARTIFACT_TYPES.storyKernelCandidates,
      candidates: list.map((c) => ({
        id: String(c.id ?? ""),
        title: typeof c.title === "string" ? c.title : undefined,
        summary: typeof c.summary === "string"
          ? c.summary
          : typeof c.logline === "string"
            ? c.logline
            : undefined,
      })).filter((c) => c.id),
      confirmationRequired: true,
    };
  }

  if (input.currentItemKey === "episode.accept") {
    const scriptKey = creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeScript, "1");
    const deltaKey = creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.stateDelta, "1");
    const scriptArtifact = await prisma.creativeArtifact.findUnique({
      where: {
        projectType_projectId_stableKey: {
          projectType: "drama",
          projectId: input.projectId,
          stableKey: scriptKey,
        },
      },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } },
    });
    const deltaArtifact = await prisma.creativeArtifact.findUnique({
      where: {
        projectType_projectId_stableKey: {
          projectType: "drama",
          projectId: input.projectId,
          stableKey: deltaKey,
        },
      },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } },
    });
    const scriptLatest = scriptArtifact?.versions[0] ?? null;
    const deltaLatest = deltaArtifact?.versions[0] ?? null;
    const candidates: ConfirmationGateDto["candidates"] = [];
    if (scriptLatest) {
      candidates.push({
        id: scriptLatest.id,
        title: scriptArtifact?.title ?? "EpisodeScript",
        summary: `script version:${scriptLatest.version} status:${scriptLatest.status}`,
      });
    }
    if (deltaLatest) {
      candidates.push({
        id: deltaLatest.id,
        title: "StateDelta",
        summary: `state_delta version:${deltaLatest.version} status:${deltaLatest.status}`,
      });
    }
    return {
      stepKey: input.currentItemKey,
      versionId: scriptLatest?.id ?? null,
      artifactType: ARTIFACT_TYPES.episodeScript,
      candidates,
      confirmationRequired: true,
    };
  }

  const stableKey = stableKeyForConfirm(input.currentItemKey);
  const artifact = await prisma.creativeArtifact.findUnique({
    where: {
      projectType_projectId_stableKey: {
        projectType: "drama",
        projectId: input.projectId,
        stableKey,
      },
    },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  const latest = artifact?.versions[0] ?? null;
  return {
    stepKey: input.currentItemKey,
    versionId: latest?.id ?? null,
    artifactType: artifact?.artifactType ?? null,
    candidates: latest
      ? [{
        id: latest.id,
        title: artifact?.title ?? latest.id,
        summary: `version:${latest.version} status:${latest.status}`,
      }]
      : [],
    confirmationRequired: true,
  };
}

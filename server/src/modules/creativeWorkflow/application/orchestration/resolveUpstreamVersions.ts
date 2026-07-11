import { prisma } from "../../../../db/prisma";
import { ARTIFACT_TYPES } from "../../domain/types";
import { creativeArtifactService } from "../CreativeArtifactService";

/**
 * Resolve accepted/latest upstream artifact version ids for dependency edges.
 */
export async function resolveUpstreamVersionIds(
  projectId: string,
  stepKey: string,
): Promise<string[]> {
  const keys: string[] = [];
  if (stepKey === "story.generate_candidates") {
    keys.push(creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.projectIntent));
  } else if (stepKey === "characters.generate") {
    keys.push(creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.storyKernel));
  } else if (stepKey === "series.generate_episode_map") {
    keys.push(creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.storyKernel));
    keys.push(creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.characterGraph));
  } else if (stepKey.startsWith("episode.")) {
    keys.push(creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeMap));
    if (stepKey !== "episode.build_contract") {
      keys.push(creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeContract, "1"));
    }
    if (stepKey === "episode.draft_script" || stepKey === "episode.feedback") {
      keys.push(creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.scenePlan, "1"));
    }
    if (stepKey === "episode.feedback") {
      keys.push(creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeScript, "1"));
    }
  }
  const ids: string[] = [];
  for (const key of keys) {
    const artifact = await prisma.creativeArtifact.findUnique({
      where: {
        projectType_projectId_stableKey: {
          projectType: "drama",
          projectId,
          stableKey: key,
        },
      },
    });
    if (artifact?.currentAcceptedVersionId) {
      ids.push(artifact.currentAcceptedVersionId);
    } else if (artifact) {
      const latest = await prisma.creativeArtifactVersion.findFirst({
        where: { artifactId: artifact.id },
        orderBy: { version: "desc" },
      });
      if (latest) ids.push(latest.id);
    }
  }
  return ids;
}

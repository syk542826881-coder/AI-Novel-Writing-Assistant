/**
 * Assemble controlled upstream artifact context for creative PromptAssets.
 * Reads resolveUpstreamVersionIds → version rows; never invents accepted facts.
 * Fail-closed when required upstream bindings are missing or stale.
 */

import { prisma } from "../../../../db/prisma";
import { ARTIFACT_TYPES } from "../../domain/types";
import { creativeArtifactService } from "../CreativeArtifactService";
import { resolveUpstreamVersionIds } from "../orchestration/resolveUpstreamVersions";

export interface CreativeUpstreamArtifactContext {
  versionId: string;
  artifactType: string;
  stableKey: string;
  version: number;
  status: string;
  content: Record<string, unknown>;
}

export interface CreativePromptContextBundle {
  idea: string;
  projectId: string;
  episodeOrder: number;
  acceptedStoryTitle: string | null;
  /** Ordered controlled snapshots of upstream versions for this step. */
  upstream: CreativeUpstreamArtifactContext[];
  /** Convenience lookups by artifactType (first match). */
  byType: Record<string, CreativeUpstreamArtifactContext | undefined>;
}

/** Artifact types that must be accepted/locked when used as formal upstream. */
const REQUIRE_ACCEPTED_TYPES = new Set<string>([
  ARTIFACT_TYPES.storyKernel,
  ARTIFACT_TYPES.characterGraph,
  ARTIFACT_TYPES.episodeMap,
]);

/**
 * Steps that require at least one non-empty upstream context before LLM call.
 * intake / story candidates only need idea (+ optional intent).
 */
const REQUIRE_UPSTREAM_STEPS = new Set<string>([
  "characters.generate",
  "series.generate_episode_map",
  "episode.build_contract",
  "episode.plan_scenes",
  "episode.draft_script",
  "episode.feedback",
  "episode.extract_state_delta",
]);

function isUsableStatus(status: string, artifactType: string): boolean {
  if (status === "stale" || status === "rejected" || status === "failed" || status === "superseded") {
    return false;
  }
  if (REQUIRE_ACCEPTED_TYPES.has(artifactType)) {
    return status === "accepted" || status === "locked";
  }
  // Candidate-layer upstream (script/feedback/scene/contract before accept) may be ready_for_review.
  return status === "ready_for_review" || status === "accepted" || status === "locked" || status === "candidate";
}

export async function assembleCreativePromptContext(input: {
  projectId: string;
  stepKey: string;
  idea: string;
  episodeOrder?: number;
}): Promise<CreativePromptContextBundle> {
  const versionIds = await resolveUpstreamVersionIds(input.projectId, input.stepKey);
  const upstream: CreativeUpstreamArtifactContext[] = [];
  const byType: Record<string, CreativeUpstreamArtifactContext | undefined> = {};

  for (const versionId of versionIds) {
    const row = await prisma.creativeArtifactVersion.findUnique({
      where: { id: versionId },
      include: { artifact: true },
    });
    if (!row || !row.artifact) {
      throw new Error(
        `Creative context assembly failed: missing version ${versionId} for step ${input.stepKey} (fail-closed).`,
      );
    }
    if (!isUsableStatus(row.status, row.artifact.artifactType)) {
      throw new Error(
        `Creative context assembly failed: upstream ${row.artifact.artifactType} version ${row.id} `
        + `has unusable status "${row.status}" for step ${input.stepKey} (fail-closed).`,
      );
    }
    const content = creativeArtifactService.getContent(row);
    const entry: CreativeUpstreamArtifactContext = {
      versionId: row.id,
      artifactType: row.artifact.artifactType,
      stableKey: row.artifact.stableKey,
      version: row.version,
      status: row.status,
      content,
    };
    upstream.push(entry);
    if (!byType[entry.artifactType]) {
      byType[entry.artifactType] = entry;
    }
  }

  if (REQUIRE_UPSTREAM_STEPS.has(input.stepKey) && upstream.length === 0) {
    throw new Error(
      `Creative context assembly failed: step ${input.stepKey} requires upstream artifacts but none resolved (fail-closed).`,
    );
  }

  // Step-specific required bindings (dependency correctness).
  assertRequiredBindings(input.stepKey, byType);

  let acceptedStoryTitle: string | null = null;
  const kernel = byType[ARTIFACT_TYPES.storyKernel];
  if (kernel) {
    const k = kernel.content.kernel as Record<string, unknown> | undefined;
    if (k && typeof k.title === "string") acceptedStoryTitle = k.title;
    else if (typeof kernel.content.title === "string") acceptedStoryTitle = kernel.content.title;
  }

  return {
    idea: (input.idea || "").trim(),
    projectId: input.projectId,
    episodeOrder: input.episodeOrder ?? 1,
    acceptedStoryTitle,
    upstream,
    byType,
  };
}

function assertRequiredBindings(
  stepKey: string,
  byType: Record<string, CreativeUpstreamArtifactContext | undefined>,
): void {
  const need = (type: string, label: string) => {
    if (!byType[type]) {
      throw new Error(
        `Creative context assembly failed: ${stepKey} requires ${label} (${type}) (fail-closed).`,
      );
    }
  };

  switch (stepKey) {
    case "characters.generate":
      need(ARTIFACT_TYPES.storyKernel, "accepted StoryKernel");
      break;
    case "series.generate_episode_map":
      need(ARTIFACT_TYPES.storyKernel, "accepted StoryKernel");
      need(ARTIFACT_TYPES.characterGraph, "accepted CharacterRelationshipGraph");
      break;
    case "episode.build_contract":
      need(ARTIFACT_TYPES.episodeMap, "accepted EpisodeMap");
      break;
    case "episode.plan_scenes":
      need(ARTIFACT_TYPES.episodeContract, "EpisodeContract");
      break;
    case "episode.draft_script":
      need(ARTIFACT_TYPES.episodeMap, "EpisodeMap");
      need(ARTIFACT_TYPES.episodeContract, "EpisodeContract");
      need(ARTIFACT_TYPES.scenePlan, "ScenePlan");
      break;
    case "episode.feedback":
      need(ARTIFACT_TYPES.episodeScript, "EpisodeScript");
      break;
    case "episode.extract_state_delta":
      need(ARTIFACT_TYPES.episodeScript, "EpisodeScript");
      need(ARTIFACT_TYPES.creativeFeedback, "CreativeFeedback");
      break;
    default:
      break;
  }
}

/** Compact JSON for prompt human messages (bounded). */
export function serializeUpstreamForPrompt(
  bundle: CreativePromptContextBundle,
  artifactTypes?: string[],
): string {
  const selected = artifactTypes
    ? bundle.upstream.filter((u) => artifactTypes.includes(u.artifactType))
    : bundle.upstream;
  if (selected.length === 0) return "（无上游制品）";
  return selected.map((u) => {
    const body = JSON.stringify(u.content);
    const clipped = body.length > 6000 ? `${body.slice(0, 6000)}…[truncated]` : body;
    return [
      `### ${u.artifactType}`,
      `- stableKey: ${u.stableKey}`,
      `- version: ${u.version}`,
      `- status: ${u.status}`,
      `- versionId: ${u.versionId}`,
      `- content: ${clipped}`,
    ].join("\n");
  }).join("\n\n");
}

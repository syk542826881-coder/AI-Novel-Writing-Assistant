import { createHash, randomUUID } from "node:crypto";
import { prisma } from "../../../db/prisma";
import {
  ARTIFACT_TYPES,
  CREATIVE_PROJECT_TYPE_DRAMA,
  type CreativeArtifactStatus,
  type CreativeDecisionType,
} from "../domain/types";

function stableHash(value: unknown): string {
  const normalized = typeof value === "string" ? value : JSON.stringify(value);
  return createHash("sha256").update(normalized).digest("hex");
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class CreativeArtifactService {
  async getOrCreateArtifact(input: {
    projectId: string;
    artifactType: string;
    stableKey: string;
    scopeType?: string | null;
    scopeId?: string | null;
    title?: string | null;
  }) {
    const existing = await prisma.creativeArtifact.findUnique({
      where: {
        projectType_projectId_stableKey: {
          projectType: CREATIVE_PROJECT_TYPE_DRAMA,
          projectId: input.projectId,
          stableKey: input.stableKey,
        },
      },
    });
    if (existing) return existing;
    return prisma.creativeArtifact.create({
      data: {
        id: randomUUID(),
        projectType: CREATIVE_PROJECT_TYPE_DRAMA,
        projectId: input.projectId,
        artifactType: input.artifactType,
        stableKey: input.stableKey,
        scopeType: input.scopeType ?? null,
        scopeId: input.scopeId ?? null,
        title: input.title ?? null,
        status: "candidate",
      },
    });
  }

  async createVersion(input: {
    projectId: string;
    artifactType: string;
    stableKey: string;
    content: Record<string, unknown>;
    contentText?: string | null;
    source?: string;
    status?: CreativeArtifactStatus;
    promptAssetKey?: string | null;
    promptVersion?: string | null;
    modelRoute?: string | null;
    sourceStepRunId?: string | null;
    dependsOnVersionIds?: string[];
    title?: string | null;
    scopeType?: string | null;
    scopeId?: string | null;
  }) {
    const artifact = await this.getOrCreateArtifact({
      projectId: input.projectId,
      artifactType: input.artifactType,
      stableKey: input.stableKey,
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      title: input.title,
    });

    const latest = await prisma.creativeArtifactVersion.findFirst({
      where: { artifactId: artifact.id },
      orderBy: { version: "desc" },
    });
    const nextVersion = (latest?.version ?? 0) + 1;
    const contentJson = JSON.stringify(input.content);
    const contentHash = stableHash(contentJson);

    const version = await prisma.creativeArtifactVersion.create({
      data: {
        id: randomUUID(),
        artifactId: artifact.id,
        version: nextVersion,
        status: input.status ?? "candidate",
        source: input.source ?? "ai",
        contentJson,
        contentText: input.contentText ?? null,
        contentHash,
        schemaVersion: "v1",
        promptAssetKey: input.promptAssetKey ?? null,
        promptVersion: input.promptVersion ?? null,
        modelRoute: input.modelRoute ?? null,
        sourceStepRunId: input.sourceStepRunId ?? null,
      },
    });

    if (latest && latest.status !== "superseded" && latest.status !== "rejected") {
      await prisma.creativeArtifactVersion.update({
        where: { id: latest.id },
        data: { status: "superseded" },
      });
    }

    const dependsOn = input.dependsOnVersionIds ?? [];
    for (const toVersionId of dependsOn) {
      await prisma.creativeDependency.create({
        data: {
          id: randomUUID(),
          fromVersionId: version.id,
          toVersionId,
          dependencyType: "hard",
        },
      });
    }

    await prisma.creativeArtifact.update({
      where: { id: artifact.id },
      data: {
        status: input.status ?? "candidate",
        title: input.title ?? artifact.title,
        updatedAt: new Date(),
      },
    });

    return { artifact, version };
  }

  async recordDecision(input: {
    projectId: string;
    taskId?: string | null;
    decisionType: CreativeDecisionType;
    artifactId?: string | null;
    artifactVersionId?: string | null;
    rationale?: string | null;
    payload?: Record<string, unknown> | null;
  }) {
    return prisma.creativeWorkflowDecision.create({
      data: {
        id: randomUUID(),
        taskId: input.taskId ?? null,
        projectType: CREATIVE_PROJECT_TYPE_DRAMA,
        projectId: input.projectId,
        decisionType: input.decisionType,
        artifactId: input.artifactId ?? null,
        artifactVersionId: input.artifactVersionId ?? null,
        actor: "user",
        rationale: input.rationale ?? null,
        payloadJson: input.payload ? JSON.stringify(input.payload) : null,
      },
    });
  }

  /**
   * Mark hard dependents of an upstream version as stale.
   * Returns the exact set of stale downstream version ids.
   */
  async markDependentsStale(upstreamVersionId: string): Promise<string[]> {
    const edges = await prisma.creativeDependency.findMany({
      where: { toVersionId: upstreamVersionId },
      select: { fromVersionId: true },
    });
    const downstreamIds = [...new Set(edges.map((e) => e.fromVersionId))];
    if (downstreamIds.length === 0) return [];

    await prisma.creativeArtifactVersion.updateMany({
      where: {
        id: { in: downstreamIds },
        status: { in: ["candidate", "ready_for_review", "accepted", "locked"] },
      },
      data: { status: "stale" },
    });

    const versions = await prisma.creativeArtifactVersion.findMany({
      where: { id: { in: downstreamIds } },
      select: { id: true, artifactId: true, status: true },
    });
    const artifactIds = [...new Set(versions.filter((v) => v.status === "stale").map((v) => v.artifactId))];
    if (artifactIds.length) {
      await prisma.creativeArtifact.updateMany({
        where: { id: { in: artifactIds } },
        data: { status: "stale" },
      });
    }
    return versions.filter((v) => v.status === "stale").map((v) => v.id);
  }

  async acceptVersion(input: {
    projectId: string;
    taskId?: string | null;
    versionId: string;
    lock?: boolean;
    rationale?: string | null;
  }) {
    const version = await prisma.creativeArtifactVersion.findUnique({
      where: { id: input.versionId },
      include: { artifact: true },
    });
    if (!version || version.artifact.projectId !== input.projectId) {
      throw new Error(`Artifact version not found: ${input.versionId}`);
    }
    if (version.status === "stale") {
      throw new Error("Cannot accept a stale artifact version; regenerate first.");
    }

    const status: CreativeArtifactStatus = input.lock ? "locked" : "accepted";
    await prisma.creativeArtifactVersion.update({
      where: { id: version.id },
      data: { status },
    });
    await prisma.creativeArtifact.update({
      where: { id: version.artifactId },
      data: {
        status,
        lockedByUser: Boolean(input.lock),
        currentAcceptedVersionId: version.id,
      },
    });

    const decision = await this.recordDecision({
      projectId: input.projectId,
      taskId: input.taskId,
      decisionType: input.lock ? "lock" : "accept",
      artifactId: version.artifactId,
      artifactVersionId: version.id,
      rationale: input.rationale ?? null,
    });

    return { version, decision };
  }

  async rejectVersion(input: {
    projectId: string;
    taskId?: string | null;
    versionId: string;
    rationale?: string | null;
  }) {
    const version = await prisma.creativeArtifactVersion.findUnique({
      where: { id: input.versionId },
      include: { artifact: true },
    });
    if (!version || version.artifact.projectId !== input.projectId) {
      throw new Error(`Artifact version not found: ${input.versionId}`);
    }
    await prisma.creativeArtifactVersion.update({
      where: { id: version.id },
      data: { status: "rejected" },
    });
    const decision = await this.recordDecision({
      projectId: input.projectId,
      taskId: input.taskId,
      decisionType: "reject",
      artifactId: version.artifactId,
      artifactVersionId: version.id,
      rationale: input.rationale ?? null,
    });
    return { version, decision };
  }

  async getAcceptedVersion(projectId: string, stableKey: string) {
    const artifact = await prisma.creativeArtifact.findUnique({
      where: {
        projectType_projectId_stableKey: {
          projectType: CREATIVE_PROJECT_TYPE_DRAMA,
          projectId,
          stableKey,
        },
      },
    });
    if (!artifact?.currentAcceptedVersionId) return null;
    return prisma.creativeArtifactVersion.findUnique({
      where: { id: artifact.currentAcceptedVersionId },
    });
  }

  getContent(version: { contentJson: string }): Record<string, unknown> {
    return parseJson(version.contentJson, {});
  }

  stableKeyFor(type: string, scope?: string): string {
    switch (type) {
      case ARTIFACT_TYPES.projectIntent:
        return "intent.project";
      case ARTIFACT_TYPES.storyKernelCandidates:
        return "story.candidates";
      case ARTIFACT_TYPES.storyKernel:
        return "story.kernel";
      case ARTIFACT_TYPES.characterGraph:
        return "characters.graph";
      case ARTIFACT_TYPES.episodeMap:
        return "series.episode_map";
      case ARTIFACT_TYPES.episodeContract:
        return `episode.${scope ?? 1}.contract`;
      case ARTIFACT_TYPES.scenePlan:
        return `episode.${scope ?? 1}.scenes`;
      case ARTIFACT_TYPES.episodeScript:
        return `episode.${scope ?? 1}.script`;
      case ARTIFACT_TYPES.creativeFeedback:
        return `episode.${scope ?? 1}.feedback`;
      case ARTIFACT_TYPES.stateDelta:
        return `episode.${scope ?? 1}.state_delta`;
      case ARTIFACT_TYPES.exportPackage:
        return "export.package";
      default:
        return `${type}.${scope ?? "default"}`;
    }
  }
}

export const creativeArtifactService = new CreativeArtifactService();

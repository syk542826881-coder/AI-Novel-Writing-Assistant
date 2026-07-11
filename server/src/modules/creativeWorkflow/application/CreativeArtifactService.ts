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
    return prisma.$transaction(async (tx) => {
      const existing = await tx.creativeArtifact.findUnique({
        where: {
          projectType_projectId_stableKey: {
            projectType: CREATIVE_PROJECT_TYPE_DRAMA,
            projectId: input.projectId,
            stableKey: input.stableKey,
          },
        },
      });
      const artifact = existing ?? await tx.creativeArtifact.create({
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
      const latest = await tx.creativeArtifactVersion.findFirst({
        where: { artifactId: artifact.id },
        orderBy: { version: "desc" },
      });
      const contentJson = JSON.stringify(input.content);
      const version = await tx.creativeArtifactVersion.create({
        data: {
          id: randomUUID(),
          artifactId: artifact.id,
          version: (latest?.version ?? 0) + 1,
          status: input.status ?? "candidate",
          source: input.source ?? "ai",
          contentJson,
          contentText: input.contentText ?? null,
          contentHash: stableHash(contentJson),
          schemaVersion: "v1",
          promptAssetKey: input.promptAssetKey ?? null,
          promptVersion: input.promptVersion ?? null,
          modelRoute: input.modelRoute ?? null,
          sourceStepRunId: input.sourceStepRunId ?? null,
        },
      });
      if (latest && latest.status !== "superseded" && latest.status !== "rejected") {
        await tx.creativeArtifactVersion.update({
          where: { id: latest.id },
          data: { status: "superseded" },
        });
      }
      for (const toVersionId of input.dependsOnVersionIds ?? []) {
        await tx.creativeDependency.create({
          data: {
            id: randomUUID(),
            fromVersionId: version.id,
            toVersionId,
            dependencyType: "hard",
          },
        });
      }
      await tx.creativeArtifact.update({
        where: { id: artifact.id },
        data: {
          status: input.status ?? "candidate",
          title: input.title ?? artifact.title,
          updatedAt: new Date(),
        },
      });
      return { artifact, version };
    });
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
    return prisma.$transaction(async (tx) => {
      const edges = await tx.creativeDependency.findMany({
        where: { toVersionId: upstreamVersionId },
        select: { fromVersionId: true },
      });
      const downstreamIds = [...new Set(edges.map((e) => e.fromVersionId))];
      if (downstreamIds.length === 0) return [];
      await tx.creativeArtifactVersion.updateMany({
        where: {
          id: { in: downstreamIds },
          status: { in: ["candidate", "ready_for_review", "accepted", "locked"] },
        },
        data: { status: "stale" },
      });
      const versions = await tx.creativeArtifactVersion.findMany({
        where: { id: { in: downstreamIds } },
        select: { id: true, artifactId: true, status: true },
      });
      const artifactIds = [...new Set(versions.filter((v) => v.status === "stale").map((v) => v.artifactId))];
      if (artifactIds.length) {
        await tx.creativeArtifact.updateMany({
          where: { id: { in: artifactIds } },
          data: { status: "stale" },
        });
      }
      return versions.filter((v) => v.status === "stale").map((v) => v.id);
    });
  }

  async acceptVersion(input: {
    projectId: string;
    taskId?: string | null;
    versionId: string;
    lock?: boolean;
    rationale?: string | null;
  }) {
    const results = await this.acceptVersionsAtomically({
      projectId: input.projectId,
      taskId: input.taskId,
      items: [{
        versionId: input.versionId,
        lock: input.lock,
        rationale: input.rationale,
      }],
    });
    return results[0];
  }

  /**
   * Atomically accept one or more artifact versions in a single transaction.
   * Used by episode.accept dual-accept (EpisodeScript + bound StateDelta) so a
   * mid-gate failure cannot leave partial accepts/decisions.
   *
   * Allowed statuses: candidate | ready_for_review | accepted | locked.
   * Rejected: stale | rejected | failed | superseded (and any other status).
   * Already accepted/locked items are treated as no-ops (no duplicate decision).
   */
  async acceptVersionsAtomically(input: {
    projectId: string;
    taskId?: string | null;
    items: Array<{
      versionId: string;
      lock?: boolean;
      rationale?: string | null;
    }>;
  }): Promise<Array<{
    version: { id: string; status: string; artifactId: string };
    decision: { id: string } | null;
    alreadyAccepted: boolean;
  }>> {
    if (!input.items.length) {
      throw new Error("acceptVersionsAtomically requires at least one version (fail-closed).");
    }
    const uniqueIds = [...new Set(input.items.map((i) => i.versionId))];
    if (uniqueIds.length !== input.items.length) {
      throw new Error("acceptVersionsAtomically received duplicate versionIds (fail-closed).");
    }

    return prisma.$transaction(async (tx) => {
      const loaded = [];
      for (const item of input.items) {
        const version = await tx.creativeArtifactVersion.findUnique({
          where: { id: item.versionId },
          include: { artifact: true },
        });
        if (!version || version.artifact.projectId !== input.projectId) {
          throw new Error(
            `acceptVersionsAtomically blocked: version not found in project (${item.versionId}).`,
          );
        }
        const allowed = new Set(["candidate", "ready_for_review", "accepted", "locked"]);
        if (!allowed.has(version.status)) {
          throw new Error(
            `acceptVersionsAtomically blocked: version ${item.versionId} has unusable status "${version.status}" `
            + "(stale/rejected/failed/superseded not allowed).",
          );
        }
        loaded.push({ item, version });
      }

      const results: Array<{
        version: { id: string; status: string; artifactId: string };
        decision: { id: string } | null;
        alreadyAccepted: boolean;
      }> = [];

      for (const { item, version } of loaded) {
        if (version.status === "accepted" || version.status === "locked") {
          // Already formal: keep idempotent (no duplicate accept decision), but always
          // sync currentAcceptedVersionId — createVersion(..., status:"accepted") does
          // not set the pointer by itself (story.accept kernel path).
          const status: CreativeArtifactStatus =
            item.lock ? "locked" : (version.status as CreativeArtifactStatus);
          const needsLockUpgrade = Boolean(item.lock) && version.status === "accepted";
          const needsPointer =
            version.artifact.currentAcceptedVersionId !== version.id
            || version.artifact.status !== status
            || (item.lock && !version.artifact.lockedByUser);

          if (needsLockUpgrade || needsPointer) {
            if (needsLockUpgrade || version.status !== status) {
              await tx.creativeArtifactVersion.update({
                where: { id: version.id },
                data: { status },
              });
            }
            await tx.creativeArtifact.update({
              where: { id: version.artifactId },
              data: {
                status,
                lockedByUser: Boolean(item.lock) || version.artifact.lockedByUser,
                currentAcceptedVersionId: version.id,
              },
            });
          }

          let decision: { id: string } | null = null;
          if (needsLockUpgrade) {
            decision = await tx.creativeWorkflowDecision.create({
              data: {
                id: randomUUID(),
                taskId: input.taskId ?? null,
                projectType: CREATIVE_PROJECT_TYPE_DRAMA,
                projectId: input.projectId,
                decisionType: "lock",
                artifactId: version.artifactId,
                artifactVersionId: version.id,
                actor: "user",
                rationale: item.rationale ?? null,
              },
            });
          }

          results.push({
            version: { id: version.id, status, artifactId: version.artifactId },
            decision,
            alreadyAccepted: true,
          });
          continue;
        }

        const status: CreativeArtifactStatus = item.lock ? "locked" : "accepted";
        await tx.creativeArtifactVersion.update({
          where: { id: version.id },
          data: { status },
        });
        await tx.creativeArtifact.update({
          where: { id: version.artifactId },
          data: {
            status,
            lockedByUser: Boolean(item.lock),
            currentAcceptedVersionId: version.id,
          },
        });
        const decision = await tx.creativeWorkflowDecision.create({
          data: {
            id: randomUUID(),
            taskId: input.taskId ?? null,
            projectType: CREATIVE_PROJECT_TYPE_DRAMA,
            projectId: input.projectId,
            decisionType: item.lock ? "lock" : "accept",
            artifactId: version.artifactId,
            artifactVersionId: version.id,
            actor: "user",
            rationale: item.rationale ?? null,
          },
        });
        results.push({
          version: { id: version.id, status, artifactId: version.artifactId },
          decision: { id: decision.id },
          alreadyAccepted: false,
        });
      }

      return results;
    });
  }

  async rejectVersion(input: {
    projectId: string;
    taskId?: string | null;
    versionId: string;
    rationale?: string | null;
  }) {
    return prisma.$transaction(async (tx) => {
      const version = await tx.creativeArtifactVersion.findUnique({
        where: { id: input.versionId },
        include: { artifact: true },
      });
      if (!version || version.artifact.projectId !== input.projectId) {
        throw new Error(`Artifact version not found: ${input.versionId}`);
      }
      await tx.creativeArtifactVersion.update({
        where: { id: version.id },
        data: { status: "rejected" },
      });
      const decision = await tx.creativeWorkflowDecision.create({
        data: {
          id: randomUUID(),
          taskId: input.taskId ?? null,
          projectType: CREATIVE_PROJECT_TYPE_DRAMA,
          projectId: input.projectId,
          decisionType: "reject",
          artifactId: version.artifactId,
          artifactVersionId: version.id,
          actor: "user",
          rationale: input.rationale ?? null,
        },
      });
      return { version, decision };
    });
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

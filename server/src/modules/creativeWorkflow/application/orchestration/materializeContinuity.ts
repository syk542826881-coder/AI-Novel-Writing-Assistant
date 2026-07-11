import { randomUUID } from "node:crypto";
import { prisma } from "../../../../db/prisma";

/**
 * Materialize continuity query rows from generated artifact content.
 * Authority remains on CreativeArtifactVersion; these rows are projections for domain queries.
 */
export async function materializeRelationships(
  projectId: string,
  versionId: string,
  content: Record<string, unknown>,
) {
  const relationships = (content.relationships as Array<Record<string, unknown>>) ?? [];
  for (const rel of relationships) {
    await prisma.dramaRelationship.create({
      data: {
        id: randomUUID(),
        projectId,
        fromCharacterKey: String(rel.from),
        toCharacterKey: String(rel.to),
        surfaceRelation: rel.surfaceRelation == null ? null : String(rel.surfaceRelation),
        hiddenRelation: rel.hiddenRelation == null ? null : String(rel.hiddenRelation),
        powerBalance: rel.powerBalance == null ? null : Number(rel.powerBalance),
        trustLevel: rel.trustLevel == null ? null : Number(rel.trustLevel),
        knowledgeAsymmetry:
          rel.knowledgeAsymmetry == null ? null : String(rel.knowledgeAsymmetry),
        currentPhase: rel.currentPhase == null ? null : String(rel.currentPhase),
        tensionSource: rel.tensionSource == null ? null : String(rel.tensionSource),
        secret: rel.secret == null ? null : String(rel.secret),
        validFromEpisode: Number(rel.validFromEpisode ?? 1),
        sourceArtifactVersionId: versionId,
      },
    });
  }
}

export async function materializePromises(
  projectId: string,
  versionId: string,
  content: Record<string, unknown>,
) {
  const promises = (content.promises as Array<Record<string, unknown>>) ?? [];
  for (const p of promises) {
    await prisma.dramaPromise.upsert({
      where: {
        projectId_promiseKey: {
          projectId,
          promiseKey: String(p.promiseKey),
        },
      },
      create: {
        id: randomUUID(),
        projectId,
        promiseKey: String(p.promiseKey),
        type: String(p.type ?? "mystery"),
        setupText: String(p.setupText ?? ""),
        expectedPayoff: p.expectedPayoff == null ? null : String(p.expectedPayoff),
        dueWindowStart: p.dueWindowStart == null ? null : Number(p.dueWindowStart),
        dueWindowEnd: p.dueWindowEnd == null ? null : Number(p.dueWindowEnd),
        status: "planned",
        sourceArtifactVersionId: versionId,
      },
      update: {
        setupText: String(p.setupText ?? ""),
        expectedPayoff: p.expectedPayoff == null ? null : String(p.expectedPayoff),
        sourceArtifactVersionId: versionId,
      },
    });
  }
}

export async function materializeScenes(
  projectId: string,
  versionId: string,
  content: Record<string, unknown>,
) {
  const episodeOrder = Number(content.episodeOrder ?? 1);
  const scenes = (content.scenes as Array<Record<string, unknown>>) ?? [];
  for (const scene of scenes) {
    await prisma.dramaScene.upsert({
      where: {
        projectId_episodeOrder_order: {
          projectId,
          episodeOrder,
          order: Number(scene.order),
        },
      },
      create: {
        id: randomUUID(),
        projectId,
        episodeOrder,
        order: Number(scene.order),
        location: scene.location == null ? null : String(scene.location),
        timeOfDay: scene.timeOfDay == null ? null : String(scene.timeOfDay),
        characterRefsJson: JSON.stringify(scene.characterRefs ?? []),
        objective: scene.objective == null ? null : String(scene.objective),
        obstacle: scene.obstacle == null ? null : String(scene.obstacle),
        visibleAction: scene.visibleAction == null ? null : String(scene.visibleAction),
        turn: scene.turn == null ? null : String(scene.turn),
        outState: scene.outState == null ? null : String(scene.outState),
        sourceArtifactVersionId: versionId,
      },
      update: {
        location: scene.location == null ? null : String(scene.location),
        objective: scene.objective == null ? null : String(scene.objective),
        sourceArtifactVersionId: versionId,
      },
    });
  }
}

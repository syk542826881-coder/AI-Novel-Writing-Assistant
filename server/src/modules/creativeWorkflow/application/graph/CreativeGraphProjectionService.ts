import { randomUUID } from "node:crypto";
import { prisma } from "../../../../db/prisma";
import {
  ARTIFACT_TYPES,
  CREATIVE_PROJECT_TYPE_DRAMA,
  GRAPH_VIEW_TYPES,
  type GraphEdgeDto,
  type GraphNodeDto,
  type GraphProjectionDto,
  type GraphViewType,
  type CreativeViewStateDto,
} from "../../domain/types";
import { creativeArtifactService } from "../CreativeArtifactService";

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function inEpisodeRange(
  episode: number | null,
  from: number | null | undefined,
  to: number | null | undefined,
): boolean {
  if (episode == null) return true;
  if (from != null && episode < from) return false;
  if (to != null && episode > to) return false;
  return true;
}

function defaultLayout(nodes: GraphNodeDto[]): Record<string, { x: number; y: number }> {
  const layout: Record<string, { x: number; y: number }> = {};
  nodes.forEach((node, index) => {
    const col = index % 4;
    const row = Math.floor(index / 4);
    layout[node.id] = { x: 80 + col * 220, y: 80 + row * 140 };
  });
  return layout;
}

export class CreativeGraphProjectionService {
  async project(input: {
    projectId: string;
    viewType: GraphViewType;
    episodeSnapshot?: number | null;
  }): Promise<GraphProjectionDto> {
    switch (input.viewType) {
      case "character_relationship":
        return this.projectCharacterRelationship(input.projectId, input.episodeSnapshot ?? null);
      case "storyworld":
        return this.projectStoryworld(input.projectId, input.episodeSnapshot ?? null);
      case "series_structure":
        return this.projectSeriesStructure(input.projectId, input.episodeSnapshot ?? null);
      default:
        throw new Error(`Unsupported graph view: ${input.viewType}`);
    }
  }

  private async projectCharacterRelationship(
    projectId: string,
    episodeSnapshot: number | null,
  ): Promise<GraphProjectionDto> {
    const graphVersion = await creativeArtifactService.getAcceptedVersion(
      projectId,
      creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.characterGraph),
    );
    const content = graphVersion
      ? creativeArtifactService.getContent(graphVersion)
      : { characters: [], relationships: [] };
    const characters = (content.characters as Array<Record<string, unknown>>) ?? [];
    const relationships = (content.relationships as Array<Record<string, unknown>>) ?? [];

    const dbRels = graphVersion
      ? await prisma.dramaRelationship.findMany({
        where: { projectId, sourceArtifactVersionId: graphVersion.id },
      })
      : [];
    const nodes: GraphNodeDto[] = characters.map((c) => ({
      id: `character:${String(c.key)}`,
      label: String(c.name ?? c.key),
      kind: "character",
      sourceArtifactVersionId: graphVersion?.id ?? null,
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "accepted_character_graph",
      data: {
        role: c.role,
        secret: c.secret,
        surfaceGoal: c.surfaceGoal,
        deepNeed: c.deepNeed,
      },
    }));

    const edges: GraphEdgeDto[] = [];
    for (const rel of relationships) {
      const fromEp = Number(rel.validFromEpisode ?? 1);
      if (!inEpisodeRange(episodeSnapshot, fromEp, null)) continue;
      edges.push({
        id: `rel:${String(rel.from)}->${String(rel.to)}:v${fromEp}`,
        fromNodeId: `character:${String(rel.from)}`,
        toNodeId: `character:${String(rel.to)}`,
        kind: "relationship",
        label: String(rel.surfaceRelation ?? "关系"),
        sourceArtifactVersionId: graphVersion?.id ?? null,
        validFromEpisode: fromEp,
        validToEpisode: null,
        changeReason: "character_relationship_edge",
        data: {
          surfaceRelation: rel.surfaceRelation,
          hiddenRelation: rel.hiddenRelation,
          powerBalance: rel.powerBalance,
          trustLevel: rel.trustLevel,
          knowledgeAsymmetry: rel.knowledgeAsymmetry,
          currentPhase: rel.currentPhase,
          secret: rel.secret,
        },
      });
    }

    // Include DB projection rows that may have been committed after accept.
    for (const rel of dbRels) {
      if (!inEpisodeRange(episodeSnapshot, rel.validFromEpisode, rel.validToEpisode)) continue;
      const edgeId = `rel-db:${rel.id}`;
      if (edges.some((e) => e.id === edgeId)) continue;
      edges.push({
        id: edgeId,
        fromNodeId: `character:${rel.fromCharacterKey}`,
        toNodeId: `character:${rel.toCharacterKey}`,
        kind: "relationship",
        label: rel.surfaceRelation ?? "关系",
        sourceArtifactVersionId: rel.sourceArtifactVersionId,
        validFromEpisode: rel.validFromEpisode,
        validToEpisode: rel.validToEpisode,
        changeReason: "drama_relationship_row",
        data: {
          surfaceRelation: rel.surfaceRelation,
          hiddenRelation: rel.hiddenRelation,
          powerBalance: rel.powerBalance,
          trustLevel: rel.trustLevel,
          knowledgeAsymmetry: rel.knowledgeAsymmetry,
          currentPhase: rel.currentPhase,
          secret: rel.secret,
        },
      });
    }

    return {
      viewType: "character_relationship",
      projectId,
      episodeSnapshot,
      nodes,
      edges,
      sourceVersionIds: graphVersion ? [graphVersion.id] : [],
      generatedAt: new Date().toISOString(),
    };
  }

  private async projectStoryworld(
    projectId: string,
    episodeSnapshot: number | null,
  ): Promise<GraphProjectionDto> {
    const mapVersion = await creativeArtifactService.getAcceptedVersion(
      projectId,
      creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeMap),
    );
    const charVersion = await creativeArtifactService.getAcceptedVersion(
      projectId,
      creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.characterGraph),
    );
    const map = mapVersion ? creativeArtifactService.getContent(mapVersion) : {};
    const chars = charVersion ? creativeArtifactService.getContent(charVersion) : {};
    const entities = (map.worldEntities as Array<Record<string, unknown>>) ?? [];
    const characters = (chars.characters as Array<Record<string, unknown>>) ?? [];
    const nodes: GraphNodeDto[] = [];
    const edges: GraphEdgeDto[] = [];
    const sourceVersionIds = [mapVersion?.id, charVersion?.id].filter(Boolean) as string[];

    for (const c of characters) {
      nodes.push({
        id: `character:${String(c.key)}`,
        label: String(c.name ?? c.key),
        kind: "character",
        sourceArtifactVersionId: charVersion?.id ?? null,
        validFromEpisode: 1,
        validToEpisode: null,
        changeReason: "storyworld_character",
        data: { role: c.role },
      });
    }
    for (const e of entities) {
      nodes.push({
        id: `${String(e.kind)}:${String(e.key)}`,
        label: String(e.label ?? e.key),
        kind: String(e.kind ?? "entity"),
        sourceArtifactVersionId: mapVersion?.id ?? null,
        validFromEpisode: 1,
        validToEpisode: null,
        changeReason: "storyworld_entity",
        data: {},
      });
    }

    // Connect protagonist to key props/locations for a minimal navigable world graph.
    const protagonist = characters.find((c) => c.role === "protagonist");
    if (protagonist) {
      for (const e of entities) {
        edges.push({
          id: `world:${String(protagonist.key)}->${String(e.key)}`,
          fromNodeId: `character:${String(protagonist.key)}`,
          toNodeId: `${String(e.kind)}:${String(e.key)}`,
          kind: "involves",
          label: "关联",
          sourceArtifactVersionId: mapVersion?.id ?? null,
          validFromEpisode: 1,
          validToEpisode: null,
          changeReason: "storyworld_link",
          data: {},
        });
      }
    }

    // Episode-scoped filtering: when snapshot set, only keep entities mentioned in that episode card.
    if (episodeSnapshot != null) {
      const episodes = (map.episodes as Array<Record<string, unknown>>) ?? [];
      const ep = episodes.find((item) => Number(item.order) === episodeSnapshot);
      if (ep) {
        const blob = JSON.stringify(ep);
        const filteredNodes = nodes.filter((n) => {
          if (n.kind === "character") return true;
          return blob.includes(n.label) || blob.includes(n.id.split(":")[1] ?? "");
        });
        const nodeIds = new Set(filteredNodes.map((n) => n.id));
        return {
          viewType: "storyworld",
          projectId,
          episodeSnapshot,
          nodes: filteredNodes,
          edges: edges.filter((e) => nodeIds.has(e.fromNodeId) && nodeIds.has(e.toNodeId)),
          sourceVersionIds,
          generatedAt: new Date().toISOString(),
        };
      }
    }

    return {
      viewType: "storyworld",
      projectId,
      episodeSnapshot,
      nodes,
      edges,
      sourceVersionIds,
      generatedAt: new Date().toISOString(),
    };
  }

  private async projectSeriesStructure(
    projectId: string,
    episodeSnapshot: number | null,
  ): Promise<GraphProjectionDto> {
    const mapVersion = await creativeArtifactService.getAcceptedVersion(
      projectId,
      creativeArtifactService.stableKeyFor(ARTIFACT_TYPES.episodeMap),
    );
    const map = mapVersion ? creativeArtifactService.getContent(mapVersion) : {};
    const episodes = (map.episodes as Array<Record<string, unknown>>) ?? [];
    const promises = (map.promises as Array<Record<string, unknown>>) ?? [];
    const dbPromises = mapVersion
      ? await prisma.dramaPromise.findMany({
        where: { projectId, sourceArtifactVersionId: mapVersion.id },
      })
      : [];

    const nodes: GraphNodeDto[] = [];
    const edges: GraphEdgeDto[] = [];

    for (const ep of episodes) {
      const order = Number(ep.order);
      if (episodeSnapshot != null && order > episodeSnapshot) continue;
      nodes.push({
        id: `episode:${order}`,
        label: `第${order}集 ${String(ep.title ?? "")}`.trim(),
        kind: "episode",
        sourceArtifactVersionId: mapVersion?.id ?? null,
        validFromEpisode: order,
        validToEpisode: order,
        changeReason: "episode_map",
        data: {
          objective: ep.objective,
          endingHook: ep.endingHook,
        },
      });
      if (order > 1) {
        edges.push({
          id: `seq:${order - 1}->${order}`,
          fromNodeId: `episode:${order - 1}`,
          toNodeId: `episode:${order}`,
          kind: "sequence",
          label: "下一集",
          sourceArtifactVersionId: mapVersion?.id ?? null,
          validFromEpisode: order - 1,
          validToEpisode: order,
          changeReason: "episode_sequence",
          data: {},
        });
      }
    }

    for (const p of promises) {
      const key = String(p.promiseKey);
      nodes.push({
        id: `promise:${key}`,
        label: key,
        kind: "promise",
        sourceArtifactVersionId: mapVersion?.id ?? null,
        validFromEpisode: Number(p.dueWindowStart ?? 1),
        validToEpisode: p.dueWindowEnd == null ? null : Number(p.dueWindowEnd),
        changeReason: "promise_ledger",
        data: {
          type: p.type,
          setupText: p.setupText,
          expectedPayoff: p.expectedPayoff,
        },
      });
    }

    for (const ep of episodes) {
      const order = Number(ep.order);
      const actions = (ep.promiseActions as Array<Record<string, unknown>>) ?? [];
      for (const action of actions) {
        const promiseKey = String(action.promiseKey);
        edges.push({
          id: `promise-action:${promiseKey}:${order}:${String(action.action)}`,
          fromNodeId: `episode:${order}`,
          toNodeId: `promise:${promiseKey}`,
          kind: String(action.action ?? "advance"),
          label: String(action.action ?? "advance"),
          sourceArtifactVersionId: mapVersion?.id ?? null,
          validFromEpisode: order,
          validToEpisode: order,
          changeReason: "promise_action",
          data: {},
        });
      }
    }

    for (const p of dbPromises) {
      if (!nodes.some((n) => n.id === `promise:${p.promiseKey}`)) {
        nodes.push({
          id: `promise:${p.promiseKey}`,
          label: p.promiseKey,
          kind: "promise",
          sourceArtifactVersionId: p.sourceArtifactVersionId,
          validFromEpisode: p.setupEpisode ?? p.dueWindowStart ?? 1,
          validToEpisode: p.payoffEpisode ?? p.dueWindowEnd,
          changeReason: "drama_promise_row",
          data: { status: p.status, type: p.type, setupText: p.setupText },
        });
      }
    }

    return {
      viewType: "series_structure",
      projectId,
      episodeSnapshot,
      nodes,
      edges,
      sourceVersionIds: mapVersion ? [mapVersion.id] : [],
      generatedAt: new Date().toISOString(),
    };
  }

  async getOrCreateViewState(input: {
    projectId: string;
    viewType: GraphViewType;
  }): Promise<CreativeViewStateDto> {
    const existing = await prisma.creativeViewState.findUnique({
      where: {
        projectType_projectId_viewType: {
          projectType: CREATIVE_PROJECT_TYPE_DRAMA,
          projectId: input.projectId,
          viewType: input.viewType,
        },
      },
    });
    if (existing) {
      return this.toDto(existing);
    }
    const projection = await this.project({
      projectId: input.projectId,
      viewType: input.viewType,
    });
    const layout = defaultLayout(projection.nodes);
    const created = await prisma.creativeViewState.create({
      data: {
        id: randomUUID(),
        projectType: CREATIVE_PROJECT_TYPE_DRAMA,
        projectId: input.projectId,
        viewType: input.viewType,
        layoutJson: JSON.stringify(layout),
        collapsedGroupsJson: "[]",
        filtersJson: "{}",
        focusNodeId: null,
        episodeSnapshot: null,
      },
    });
    return this.toDto(created);
  }

  async saveViewState(input: {
    projectId: string;
    viewType: GraphViewType;
    layout?: Record<string, { x: number; y: number }>;
    collapsedGroups?: string[];
    filters?: Record<string, unknown>;
    focusNodeId?: string | null;
    episodeSnapshot?: number | null;
  }): Promise<CreativeViewStateDto> {
    const current = await this.getOrCreateViewState({
      projectId: input.projectId,
      viewType: input.viewType,
    });
    const updated = await prisma.creativeViewState.update({
      where: { id: current.id },
      data: {
        layoutJson: JSON.stringify(input.layout ?? current.layout),
        collapsedGroupsJson: JSON.stringify(input.collapsedGroups ?? current.collapsedGroups),
        filtersJson: JSON.stringify(input.filters ?? current.filters),
        focusNodeId: input.focusNodeId === undefined ? current.focusNodeId : input.focusNodeId,
        episodeSnapshot:
          input.episodeSnapshot === undefined ? current.episodeSnapshot : input.episodeSnapshot,
      },
    });
    return this.toDto(updated);
  }

  async deleteViewState(projectId: string, viewType: GraphViewType): Promise<void> {
    await prisma.creativeViewState.deleteMany({
      where: {
        projectType: CREATIVE_PROJECT_TYPE_DRAMA,
        projectId,
        viewType,
      },
    });
  }

  async rebuildDefaultViewState(projectId: string, viewType: GraphViewType) {
    await this.deleteViewState(projectId, viewType);
    return this.getOrCreateViewState({ projectId, viewType });
  }

  listViewTypes(): GraphViewType[] {
    return [...GRAPH_VIEW_TYPES];
  }

  private toDto(row: {
    id: string;
    projectId: string;
    viewType: string;
    layoutJson: string;
    collapsedGroupsJson: string;
    filtersJson: string;
    focusNodeId: string | null;
    episodeSnapshot: number | null;
  }): CreativeViewStateDto {
    return {
      id: row.id,
      projectId: row.projectId,
      viewType: row.viewType as GraphViewType,
      layout: parseJson(row.layoutJson, {}),
      collapsedGroups: parseJson(row.collapsedGroupsJson, []),
      filters: parseJson(row.filtersJson, {}),
      focusNodeId: row.focusNodeId,
      episodeSnapshot: row.episodeSnapshot,
    };
  }
}

export const creativeGraphProjectionService = new CreativeGraphProjectionService();

/**
 * Synthetic demo fixtures for Phase 2 cockpit (no real DB / LLM).
 * Mirrors Phase 1 graph projection shapes so UI can run offline.
 */

import type {
  CreativeCockpitProjection,
  CreativeViewStateDto,
  GraphProjectionDto,
  GraphViewType,
} from "../../../../../shared/types/creativeCockpit.ts";
import {
  buildNextAction,
  buildRecoveryInfo,
  buildStageProgress,
  rebuildDefaultViewState,
} from "./cockpitProjection.ts";

export const DEMO_PROJECT_ID = "demo-short-drama-vertical-slice";
export const DEMO_TASK_ID = "demo-task-vertical-slice";

function characterRelationshipGraph(episodeSnapshot: number | null): GraphProjectionDto {
  const nodes = [
    {
      id: "character:lin_yan",
      label: "林砚",
      kind: "character",
      sourceArtifactVersionId: "ver:char-graph-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "accepted_character_graph",
      data: { role: "protagonist", secret: "假身份入职", surfaceGoal: "查清父亲失踪" },
    },
    {
      id: "character:su_qing",
      label: "苏晴",
      kind: "character",
      sourceArtifactVersionId: "ver:char-graph-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "accepted_character_graph",
      data: { role: "heroine", secret: "掌握内部账本", surfaceGoal: "保住家业" },
    },
    {
      id: "character:zhao_kun",
      label: "赵坤",
      kind: "character",
      sourceArtifactVersionId: "ver:char-graph-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "accepted_character_graph",
      data: { role: "antagonist", secret: "幕后收购者", surfaceGoal: "吞并公司" },
    },
  ];

  const edges = [
    {
      id: "rel:lin_yan->su_qing:v1",
      fromNodeId: "character:lin_yan",
      toNodeId: "character:su_qing",
      kind: "relationship",
      label: "表面同事 / 暗中同盟",
      sourceArtifactVersionId: "ver:char-graph-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "character_relationship_edge",
      data: {
        surfaceRelation: "新同事",
        hiddenRelation: "互相试探的同盟",
        powerBalance: "su_qing_higher",
        trustLevel: 0.35,
        knowledgeAsymmetry: "su_qing_knows_more",
        currentPhase: "试探",
      },
    },
    {
      id: "rel:lin_yan->zhao_kun:v1",
      fromNodeId: "character:lin_yan",
      toNodeId: "character:zhao_kun",
      kind: "relationship",
      label: "上下级对立",
      sourceArtifactVersionId: "ver:char-graph-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "character_relationship_edge",
      data: {
        surfaceRelation: "下属与上司",
        hiddenRelation: "仇敌",
        powerBalance: "zhao_kun_higher",
        trustLevel: 0.1,
        knowledgeAsymmetry: "zhao_kun_knows_more",
        currentPhase: "压制",
      },
    },
    {
      id: "rel:su_qing->zhao_kun:v2",
      fromNodeId: "character:su_qing",
      toNodeId: "character:zhao_kun",
      kind: "relationship",
      label: "利益捆绑（第2集起）",
      sourceArtifactVersionId: "ver:char-graph-1",
      validFromEpisode: 2,
      validToEpisode: null,
      changeReason: "character_relationship_edge",
      data: {
        surfaceRelation: "合作伙伴",
        hiddenRelation: "互相利用",
        powerBalance: "balanced",
        trustLevel: 0.2,
        currentPhase: "交易",
      },
    },
  ].filter((edge) => {
    if (episodeSnapshot == null) return true;
    return edge.validFromEpisode <= episodeSnapshot;
  });

  return {
    viewType: "character_relationship",
    projectId: DEMO_PROJECT_ID,
    episodeSnapshot,
    nodes,
    edges,
    sourceVersionIds: ["ver:char-graph-1"],
    generatedAt: "2026-07-11T00:00:00.000Z",
  };
}

function storyworldGraph(episodeSnapshot: number | null): GraphProjectionDto {
  const nodes = [
    {
      id: "character:lin_yan",
      label: "林砚",
      kind: "character",
      sourceArtifactVersionId: "ver:char-graph-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "storyworld_character",
      data: { role: "protagonist" },
    },
    {
      id: "character:su_qing",
      label: "苏晴",
      kind: "character",
      sourceArtifactVersionId: "ver:char-graph-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "storyworld_character",
      data: { role: "heroine" },
    },
    {
      id: "location:hq_tower",
      label: "云启大厦",
      kind: "location",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "storyworld_entity",
      data: { note: "公司总部" },
    },
    {
      id: "prop:black_ledger",
      label: "黑账本",
      kind: "prop",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "storyworld_entity",
      data: { note: "核心证据" },
    },
    {
      id: "location:old_warehouse",
      label: "旧仓库",
      kind: "location",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 2,
      validToEpisode: null,
      changeReason: "storyworld_entity",
      data: { note: "第2集关键地点" },
    },
  ];

  const edges = [
    {
      id: "world:lin_yan->hq_tower",
      fromNodeId: "character:lin_yan",
      toNodeId: "location:hq_tower",
      kind: "involves",
      label: "入职",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "storyworld_link",
      data: {},
    },
    {
      id: "world:su_qing->black_ledger",
      fromNodeId: "character:su_qing",
      toNodeId: "prop:black_ledger",
      kind: "involves",
      label: "持有",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "storyworld_link",
      data: {},
    },
    {
      id: "world:lin_yan->old_warehouse",
      fromNodeId: "character:lin_yan",
      toNodeId: "location:old_warehouse",
      kind: "involves",
      label: "追查",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 2,
      validToEpisode: null,
      changeReason: "storyworld_link",
      data: {},
    },
  ];

  let filteredNodes = nodes;
  let filteredEdges = edges;
  if (episodeSnapshot != null) {
    // Episode-scoped: drop entities not yet introduced.
    const allowedEntityIds = new Set(
      nodes
        .filter((n) => {
          if (n.kind === "character") return true;
          return (n.validFromEpisode ?? 1) <= episodeSnapshot;
        })
        .map((n) => n.id),
    );
    filteredNodes = nodes.filter((n) => allowedEntityIds.has(n.id));
    filteredEdges = edges.filter(
      (e) =>
        allowedEntityIds.has(e.fromNodeId) &&
        allowedEntityIds.has(e.toNodeId) &&
        (e.validFromEpisode ?? 1) <= episodeSnapshot,
    );
  }

  return {
    viewType: "storyworld",
    projectId: DEMO_PROJECT_ID,
    episodeSnapshot,
    nodes: filteredNodes,
    edges: filteredEdges,
    sourceVersionIds: ["ver:episode-map-1", "ver:char-graph-1"],
    generatedAt: "2026-07-11T00:00:00.000Z",
  };
}

function seriesStructureGraph(episodeSnapshot: number | null): GraphProjectionDto {
  const episodeNodes = [1, 2, 3].map((order) => ({
    id: `episode:${order}`,
    label: `第${order}集`,
    kind: "episode",
    sourceArtifactVersionId: "ver:episode-map-1",
    validFromEpisode: order,
    validToEpisode: order,
    changeReason: "episode_map",
    data: {
      objective:
        order === 1
          ? "入职并拿到第一条线索"
          : order === 2
            ? "仓库对峙升级"
            : "公开账本反转",
      endingHook: order === 3 ? "更大幕后现身" : "钩子递进",
    },
  }));

  const promiseNodes = [
    {
      id: "promise:father_missing",
      label: "父亲失踪真相",
      kind: "promise",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 1,
      validToEpisode: 3,
      changeReason: "promise_ledger",
      data: { type: "mystery", setupText: "林砚入职动机", expectedPayoff: "第3集部分兑现" },
    },
    {
      id: "promise:black_ledger",
      label: "黑账本",
      kind: "promise",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 1,
      validToEpisode: 3,
      changeReason: "promise_ledger",
      data: { type: "evidence", setupText: "苏晴暗示账本", expectedPayoff: "第3集公开" },
    },
  ];

  const nodes = [
    ...episodeNodes.filter((n) => episodeSnapshot == null || n.validFromEpisode <= episodeSnapshot),
    ...promiseNodes,
  ];

  const edges = [
    {
      id: "seq:1->2",
      fromNodeId: "episode:1",
      toNodeId: "episode:2",
      kind: "sequence",
      label: "下一集",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 1,
      validToEpisode: 2,
      changeReason: "episode_sequence",
      data: {},
    },
    {
      id: "seq:2->3",
      fromNodeId: "episode:2",
      toNodeId: "episode:3",
      kind: "sequence",
      label: "下一集",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 2,
      validToEpisode: 3,
      changeReason: "episode_sequence",
      data: {},
    },
    {
      id: "promise-action:father_missing:1:setup",
      fromNodeId: "episode:1",
      toNodeId: "promise:father_missing",
      kind: "setup",
      label: "设置",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 1,
      validToEpisode: 1,
      changeReason: "promise_action",
      data: {},
    },
    {
      id: "promise-action:black_ledger:1:setup",
      fromNodeId: "episode:1",
      toNodeId: "promise:black_ledger",
      kind: "setup",
      label: "设置",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 1,
      validToEpisode: 1,
      changeReason: "promise_action",
      data: {},
    },
    {
      id: "promise-action:father_missing:2:advance",
      fromNodeId: "episode:2",
      toNodeId: "promise:father_missing",
      kind: "advance",
      label: "推进",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 2,
      validToEpisode: 2,
      changeReason: "promise_action",
      data: {},
    },
    {
      id: "promise-action:black_ledger:3:payoff",
      fromNodeId: "episode:3",
      toNodeId: "promise:black_ledger",
      kind: "payoff",
      label: "兑现",
      sourceArtifactVersionId: "ver:episode-map-1",
      validFromEpisode: 3,
      validToEpisode: 3,
      changeReason: "promise_action",
      data: {},
    },
  ].filter((edge) => {
    if (episodeSnapshot == null) return true;
    const nodeIds = new Set(nodes.map((n) => n.id));
    return nodeIds.has(edge.fromNodeId) && nodeIds.has(edge.toNodeId);
  });

  return {
    viewType: "series_structure",
    projectId: DEMO_PROJECT_ID,
    episodeSnapshot,
    nodes,
    edges,
    sourceVersionIds: ["ver:episode-map-1"],
    generatedAt: "2026-07-11T00:00:00.000Z",
  };
}

export function buildDemoGraph(
  viewType: GraphViewType,
  episodeSnapshot: number | null = null,
): GraphProjectionDto {
  switch (viewType) {
    case "character_relationship":
      return characterRelationshipGraph(episodeSnapshot);
    case "storyworld":
      return storyworldGraph(episodeSnapshot);
    case "series_structure":
      return seriesStructureGraph(episodeSnapshot);
    default:
      return characterRelationshipGraph(episodeSnapshot);
  }
}

function buildDemoViewState(viewType: GraphViewType, graph: GraphProjectionDto): CreativeViewStateDto {
  return rebuildDefaultViewState({
    projectId: DEMO_PROJECT_ID,
    viewType,
    nodes: graph.nodes,
  });
}

export type DemoScenario = "running" | "waiting_confirmation" | "paused" | "failed" | "succeeded";

export function buildDemoCockpitProjection(
  scenario: DemoScenario = "waiting_confirmation",
): CreativeCockpitProjection {
  const scenarioConfig: Record<
    DemoScenario,
    { status: CreativeCockpitProjection["taskStatus"]; stepKey: string; lastError?: string }
  > = {
    running: { status: "running", stepKey: "characters.generate" },
    waiting_confirmation: { status: "waiting_confirmation", stepKey: "characters.accept" },
    paused: { status: "paused", stepKey: "series.generate_episode_map" },
    failed: {
      status: "failed",
      stepKey: "episode.draft_script",
      lastError: "剧本生成超时（演示失败态，可恢复）",
    },
    succeeded: { status: "succeeded", stepKey: "export.build" },
  };

  const cfg = scenarioConfig[scenario];
  const graphs = {
    character_relationship: buildDemoGraph("character_relationship", null),
    storyworld: buildDemoGraph("storyworld", null),
    series_structure: buildDemoGraph("series_structure", null),
  } as const;

  const viewStates = {
    character_relationship: buildDemoViewState("character_relationship", graphs.character_relationship),
    storyworld: buildDemoViewState("storyworld", graphs.storyworld),
    series_structure: buildDemoViewState("series_structure", graphs.series_structure),
  } as const;

  return {
    mode: "demo",
    projectId: DEMO_PROJECT_ID,
    taskId: DEMO_TASK_ID,
    title: "云启迷影（演示项目）",
    idea: "假身份入职的年轻人，要在三集内揭开父亲失踪与公司黑账。",
    taskStatus: cfg.status,
    currentStepKey: cfg.stepKey,
    stages: buildStageProgress({
      currentStepKey: cfg.stepKey,
      taskStatus: cfg.status,
    }),
    currentStageId: buildStageProgress({
      currentStepKey: cfg.stepKey,
      taskStatus: cfg.status,
    }).find((s) => s.status === "current" || s.status === "needs_attention")?.stageId ?? "intent",
    nextAction: buildNextAction({
      currentStepKey: cfg.stepKey,
      taskStatus: cfg.status,
    }),
    recovery: buildRecoveryInfo({
      currentStepKey: cfg.stepKey,
      taskStatus: cfg.status,
      lastError: cfg.lastError ?? null,
      resumeReason: cfg.status === "paused" ? "user_paused" : null,
    }),
    graphs: { ...graphs },
    viewStates: { ...viewStates },
    episodeOptions: [1, 2, 3],
  };
}

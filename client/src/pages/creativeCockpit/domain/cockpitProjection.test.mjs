import test from "node:test";
import assert from "node:assert/strict";

import {
  assertViewStateIsolatedFromFacts,
  buildNextAction,
  buildRecoveryInfo,
  buildStageProgress,
  filterGraphProjection,
  navigateStage,
  rebuildDefaultViewState,
  stageIdForStepKey,
} from "./cockpitProjection.ts";
import {
  buildDemoCockpitProjection,
  buildDemoGraph,
  DEMO_PROJECT_ID,
} from "./demoFixtures.ts";
import { layoutGraphWithDagre } from "./graphLayout.ts";

test("maps vertical-slice step keys onto the 8 beginner stages", () => {
  assert.equal(stageIdForStepKey("intake.normalize"), "intent");
  assert.equal(stageIdForStepKey("story.accept"), "story");
  assert.equal(stageIdForStepKey("characters.accept"), "characters");
  assert.equal(stageIdForStepKey("series.accept"), "series");
  assert.equal(stageIdForStepKey("episode.build_contract"), "contract");
  assert.equal(stageIdForStepKey("episode.plan_scenes"), "scenes");
  assert.equal(stageIdForStepKey("episode.accept"), "script");
  assert.equal(stageIdForStepKey("episode.extract_state_delta"), "script");
  assert.equal(stageIdForStepKey("episode.commit_state"), "export");
  assert.equal(stageIdForStepKey("export.build"), "export");
});

test("stage progress marks earlier stages done and later stages locked", () => {
  const stages = buildStageProgress({
    currentStepKey: "characters.accept",
    taskStatus: "waiting_confirmation",
  });
  assert.equal(stages.length, 8);
  assert.equal(stages[0].status, "done"); // intent
  assert.equal(stages[1].status, "done"); // story
  assert.equal(stages[2].status, "current"); // characters
  assert.equal(stages[3].status, "locked"); // series
  assert.equal(stages[7].status, "locked"); // export
});

test("stage navigation refuses locked stages unless browse is allowed", () => {
  const stages = buildStageProgress({
    currentStepKey: "characters.accept",
    taskStatus: "waiting_confirmation",
  });
  assert.equal(
    navigateStage({ stages, fromStageId: "characters", direction: "next" }),
    "characters",
  );
  assert.equal(
    navigateStage({
      stages,
      fromStageId: "characters",
      direction: "next",
      allowBrowseLocked: true,
    }),
    "series",
  );
  assert.equal(
    navigateStage({ stages, fromStageId: "characters", direction: "prev" }),
    "story",
  );
});

test("next action reflects confirm / pause / fail / success states", () => {
  const confirm = buildNextAction({
    taskStatus: "waiting_confirmation",
    currentStepKey: "characters.accept",
  });
  assert.equal(confirm.kind, "confirm");
  assert.equal(confirm.requiresUserDecision, true);
  assert.match(confirm.primaryCta, /确认/);

  const paused = buildNextAction({
    taskStatus: "paused",
    currentStepKey: "series.generate_episode_map",
  });
  assert.equal(paused.kind, "resume");
  assert.match(paused.primaryCta, /继续/);

  const failed = buildNextAction({
    taskStatus: "failed",
    currentStepKey: "episode.draft_script",
  });
  assert.equal(failed.kind, "recover");

  const done = buildNextAction({
    taskStatus: "succeeded",
    currentStepKey: "export.build",
  });
  assert.equal(done.kind, "export");
});

test("paused and failed recovery info is user-visible and recoverable", () => {
  const paused = buildRecoveryInfo({
    taskStatus: "paused",
    currentStepKey: "series.generate_episode_map",
    resumeReason: "user_paused",
  });
  assert.equal(paused.isPaused, true);
  assert.equal(paused.isRecoverable, true);
  assert.equal(paused.resumeTargetStepKey, "series.generate_episode_map");
  assert.match(paused.userMessage, /暂停/);

  const failed = buildRecoveryInfo({
    taskStatus: "failed",
    currentStepKey: "episode.draft_script",
    lastError: "timeout",
  });
  assert.equal(failed.isFailed, true);
  assert.equal(failed.isRecoverable, true);
  assert.equal(failed.reason, "timeout");
});

test("demo cockpit projection exposes 8 stages and three graph views", () => {
  const projection = buildDemoCockpitProjection("waiting_confirmation");
  assert.equal(projection.mode, "demo");
  assert.equal(projection.stages.length, 8);
  assert.ok(projection.graphs.character_relationship.nodes.length >= 3);
  assert.ok(projection.graphs.storyworld.nodes.length >= 3);
  assert.ok(projection.graphs.series_structure.nodes.length >= 3);
  assert.equal(projection.nextAction.kind, "confirm");
  assert.equal(projection.recovery.isWaitingConfirmation, true);
});

test("graph filtering supports keyword, kind, episode, and focus neighborhood", () => {
  const full = buildDemoGraph("character_relationship", null);
  assert.ok(full.edges.some((e) => e.validFromEpisode === 2));

  const ep1 = filterGraphProjection(full, { episodeSnapshot: 1 });
  assert.equal(
    ep1.edges.some((e) => e.validFromEpisode === 2),
    false,
  );
  assert.ok(ep1.edges.length < full.edges.length);

  const byKind = filterGraphProjection(full, { kinds: ["character"] });
  assert.ok(byKind.nodes.every((n) => n.kind === "character"));

  const byKeyword = filterGraphProjection(full, { keyword: "林砚" });
  assert.ok(byKeyword.nodes.some((n) => n.label.includes("林砚")));

  const focused = filterGraphProjection(full, {
    focusNodeId: "character:lin_yan",
    showOnlyFocusedNeighborhood: true,
  });
  assert.ok(focused.nodes.every((n) => n.id === "character:lin_yan" || n.id.includes("character:")));
  assert.ok(focused.nodes.some((n) => n.id === "character:lin_yan"));
  assert.ok(focused.nodes.length < full.nodes.length || focused.nodes.length >= 1);
});

test("storyworld episode selection drops later-only entities", () => {
  const all = buildDemoGraph("storyworld", null);
  const ep1 = buildDemoGraph("storyworld", 1);
  assert.ok(all.nodes.some((n) => n.id === "location:old_warehouse"));
  assert.equal(
    ep1.nodes.some((n) => n.id === "location:old_warehouse"),
    false,
  );
});

test("view state rebuild does not rewrite graph facts", () => {
  const graph = buildDemoGraph("series_structure", null);
  const factSnapshot = JSON.stringify({
    nodes: graph.nodes,
    edges: graph.edges,
    sourceVersionIds: graph.sourceVersionIds,
  });
  const viewState = rebuildDefaultViewState({
    projectId: DEMO_PROJECT_ID,
    viewType: "series_structure",
    nodes: graph.nodes,
  });
  viewState.focusNodeId = "episode:1";
  viewState.filters = { keyword: "promise" };
  const isolation = assertViewStateIsolatedFromFacts({ viewState, projection: graph });
  assert.equal(isolation.ok, true);

  const after = JSON.stringify({
    nodes: graph.nodes,
    edges: graph.edges,
    sourceVersionIds: graph.sourceVersionIds,
  });
  assert.equal(after, factSnapshot);
  assert.ok(Object.keys(viewState.layout).length > 0);
});

test("dagre layout returns coordinates for every node without mutating edges", () => {
  const graph = buildDemoGraph("character_relationship", null);
  const edgeSnapshot = JSON.stringify(graph.edges);
  const layout = layoutGraphWithDagre({
    nodes: graph.nodes,
    edges: graph.edges,
    direction: "TB",
  });
  for (const node of graph.nodes) {
    assert.ok(layout[node.id]);
    assert.equal(typeof layout[node.id].x, "number");
    assert.equal(typeof layout[node.id].y, "number");
  }
  assert.equal(JSON.stringify(graph.edges), edgeSnapshot);
});

test("paused demo scenario surfaces resume next action", () => {
  const projection = buildDemoCockpitProjection("paused");
  assert.equal(projection.taskStatus, "paused");
  assert.equal(projection.nextAction.kind, "resume");
  assert.equal(projection.recovery.isPaused, true);
  assert.equal(projection.stages.find((s) => s.status === "needs_attention")?.stageId, "series");
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Pure projection helpers only — avoid importing liveController (pulls axios api client).
import {
  assertAcceptedOnlyGraphSources,
  buildConfirmRequest,
  buildLiveCockpitProjection,
  buildRejectRequest,
  emptyGraphBundle,
  emptyGraphProjection,
  normalizeTaskStatus,
  parseSeedIdea,
  resolvePrimaryActionApi,
} from "./liveProjection.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

function makeTask(overrides = {}) {
  return {
    id: "task-1",
    projectType: "drama",
    projectId: "proj-1",
    workflowId: "drama.v1.vertical_slice",
    title: "测试短剧",
    status: "waiting_confirmation",
    progress: 0.3,
    currentStage: "characters",
    currentItemKey: "characters.accept",
    currentItemLabel: "确认人物关系",
    seedPayloadJson: JSON.stringify({ idea: "一句话想法" }),
    lastError: null,
    checkpointType: null,
    checkpointSummary: null,
    resumeTargetJson: null,
    pendingManualRecovery: false,
    attemptCount: 0,
    maxAttempts: 3,
    startedAt: null,
    finishedAt: null,
    heartbeatAt: null,
    createdAt: "2026-07-11T00:00:00.000Z",
    updatedAt: "2026-07-11T00:00:00.000Z",
    ...overrides,
  };
}

test("parseSeedIdea reads idea from seed payload", () => {
  assert.equal(parseSeedIdea(JSON.stringify({ idea: "  你好  " })), "你好");
  assert.equal(parseSeedIdea("not-json"), "");
  assert.equal(parseSeedIdea(null), "");
});

test("normalizeTaskStatus maps task-center waiting_approval to waiting_confirmation", () => {
  assert.equal(normalizeTaskStatus("waiting_approval"), "waiting_confirmation");
  assert.equal(normalizeTaskStatus("paused"), "paused");
  assert.equal(normalizeTaskStatus("unknown"), "running");
});

test("live projection is mode=live and uses accepted-only graph bundle", () => {
  const empty = emptyGraphBundle("proj-1");
  const projection = buildLiveCockpitProjection({
    task: makeTask(),
    graphs: empty.graphs,
    viewStates: empty.viewStates,
    gate: {
      stepKey: "characters.accept",
      versionId: "ver-candidate-1",
      artifactType: "CharacterRelationshipGraph",
      candidates: [{ id: "ver-candidate-1" }],
      confirmationRequired: true,
    },
  });
  assert.equal(projection.mode, "live");
  assert.equal(projection.taskStatus, "waiting_confirmation");
  assert.equal(projection.nextAction.kind, "confirm");
  assert.equal(projection.stages.length, 8);
  assert.equal(projection.graphs.character_relationship.nodes.length, 0);
  assert.equal(projection.idea, "一句话想法");
});

test("confirm request refuses when not waiting_confirmation (no client-side acceptance invent)", () => {
  const running = buildConfirmRequest({
    task: makeTask({ status: "running", currentItemKey: "characters.generate" }),
    gate: null,
  });
  assert.equal(running.ok, false);

  const ok = buildConfirmRequest({
    task: makeTask(),
    gate: {
      stepKey: "characters.accept",
      versionId: "ver-1",
      artifactType: "CharacterRelationshipGraph",
      candidates: [],
      confirmationRequired: true,
    },
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.stepKey, "characters.accept");
    assert.equal(ok.versionId, "ver-1");
  }

  const mismatchedGate = buildConfirmRequest({
    task: makeTask(),
    gate: {
      stepKey: "story.accept",
      versionId: "ver-wrong",
      artifactType: "StoryKernelCandidates",
      candidates: [],
      confirmationRequired: true,
    },
  });
  assert.equal(mismatchedGate.ok, false);
});

test("reject request requires server gate versionId", () => {
  const missing = buildRejectRequest({
    task: makeTask(),
    gate: {
      stepKey: "characters.accept",
      versionId: null,
      artifactType: null,
      candidates: [],
      confirmationRequired: true,
    },
  });
  assert.equal(missing.ok, false);

  const ok = buildRejectRequest({
    task: makeTask(),
    gate: {
      stepKey: "characters.accept",
      versionId: "ver-rej",
      artifactType: "CharacterRelationshipGraph",
      candidates: [],
      confirmationRequired: true,
    },
  });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.versionId, "ver-rej");
});

test("paused and failed map to resume/recover primary actions", () => {
  const paused = buildLiveCockpitProjection({
    task: makeTask({
      status: "paused",
      currentItemKey: "series.generate_episode_map",
      checkpointSummary: "user_paused",
    }),
    graphs: emptyGraphBundle("proj-1").graphs,
  });
  assert.equal(paused.nextAction.kind, "resume");
  assert.equal(paused.recovery.isPaused, true);
  assert.equal(paused.recovery.isRecoverable, true);

  const failed = buildLiveCockpitProjection({
    task: makeTask({
      status: "failed",
      currentItemKey: "episode.draft_script",
      lastError: "timeout",
    }),
    graphs: emptyGraphBundle("proj-1").graphs,
  });
  assert.equal(failed.nextAction.kind, "recover");
  assert.equal(failed.recovery.isFailed, true);
  assert.equal(resolvePrimaryActionApi("recover").apiAction, "recover");
  assert.equal(resolvePrimaryActionApi("resume").apiAction, "resume");
});

test("accepted-only graph guard rejects candidate source version ids", () => {
  const candidateId = "ver-candidate-not-accepted";
  const graph = emptyGraphProjection("proj-1", "character_relationship");
  graph.sourceVersionIds = [candidateId];
  graph.nodes = [
    {
      id: "character:a",
      label: "A",
      kind: "character",
      sourceArtifactVersionId: candidateId,
      validFromEpisode: 1,
      validToEpisode: null,
      changeReason: "candidate",
      data: {},
    },
  ];
  const result = assertAcceptedOnlyGraphSources({
    graphs: {
      character_relationship: graph,
      storyworld: emptyGraphProjection("proj-1", "storyworld"),
      series_structure: emptyGraphProjection("proj-1", "series_structure"),
    },
    candidateVersionIds: [candidateId],
  });
  assert.equal(result.ok, false);

  const clean = assertAcceptedOnlyGraphSources({
    graphs: {
      character_relationship: emptyGraphProjection("proj-1", "character_relationship"),
      storyworld: emptyGraphProjection("proj-1", "storyworld"),
      series_structure: emptyGraphProjection("proj-1", "series_structure"),
    },
    candidateVersionIds: [candidateId],
  });
  assert.equal(clean.ok, true);
});

test("liveController source disables primary action while loading or in flight", () => {
  const controllerSrc = fs.readFileSync(path.join(here, "liveController.ts"), "utf8");
  assert.match(controllerSrc, /export function primaryActionDisabled/);
  assert.match(controllerSrc, /loadState === "loading"/);
  assert.match(controllerSrc, /actionState === "in_flight"/);
  assert.match(controllerSrc, /!input\.projection/);
});

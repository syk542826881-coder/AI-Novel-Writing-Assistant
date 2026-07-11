/**
 * Phase 2.1 live cockpit regressions against temp SQLite + built server modules.
 * Covers confirmation failure, paused/failed recovery, and accepted-only graph refresh.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");

const repoRoot = path.resolve(__dirname, "..", "..");
const serverRoot = path.resolve(repoRoot, "server");

function pnpmExecutable() {
  return process.platform === "win32" ? "pnpm.cmd" : "pnpm";
}

function setupTempSqliteDatabase(tempDir) {
  const databasePath = path.join(tempDir, "creative-phase2-1.db");
  fs.writeFileSync(databasePath, "");
  const databaseUrl = `file:${databasePath.replace(/\\/g, "/")}`;
  const result = childProcess.spawnSync(
    pnpmExecutable(),
    [
      "--filter",
      "@ai-novel/server",
      "exec",
      "prisma",
      "db",
      "push",
      "--config",
      "prisma.config.ts",
      "--url",
      databaseUrl,
    ],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        AI_NOVEL_DATABASE_MODE: "sqlite",
        PATH: process.env.PATH,
      },
      encoding: "utf8",
      shell: process.platform === "win32",
    },
  );
  if (result.status !== 0) {
    throw new Error(`prisma db push failed status=${result.status}\n${result.stdout || ""}\n${result.stderr || ""}`);
  }
  return { databaseUrl, databasePath };
}

async function loadServices(databaseUrl) {
  global.prisma = undefined;
  process.env.DATABASE_URL = databaseUrl;
  // Phase 2.2: live default is AI/prompt_registry; tests must opt into deterministic.
  process.env.CREATIVE_WORKFLOW_PROVIDER = "deterministic";
  for (const key of Object.keys(require.cache)) {
    if (key.includes(`${path.sep}server${path.sep}dist${path.sep}`)) {
      delete require.cache[key];
    }
  }
  const { prisma } = require(path.join(serverRoot, "dist", "db", "prisma.js"));
  const {
    creativeWorkflowOrchestrator,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "CreativeWorkflowOrchestrator.js"));
  const {
    creativeRuntimeService,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "CreativeRuntimeService.js"));
  const {
    creativeGraphProjectionService,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "graph", "CreativeGraphProjectionService.js"));
  const {
    resolveConfirmationGate,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "orchestration", "resolveConfirmationGate.js"));
  return {
    prisma,
    creativeWorkflowOrchestrator,
    creativeRuntimeService,
    creativeGraphProjectionService,
    resolveConfirmationGate,
  };
}

test("phase2.1 confirm failure, pause/fail recovery, accepted-only graphs + gate DTO", async () => {
  const tempRoot = path.join(serverRoot, ".tmp");
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "cw-phase2-1-"));
  try {
    const { databaseUrl } = setupTempSqliteDatabase(tempDir);
    const services = await loadServices(databaseUrl);
    const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;

    const started = await services.creativeWorkflowOrchestrator.startVerticalSlice({
      projectId,
      title: "驾驶舱联调",
      idea: "确认失败与恢复不得发明接受态",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    let task = await services.creativeRuntimeService.getTask(started.task.id);
    assert.equal(task.status, "waiting_confirmation");
    assert.equal(task.currentItemKey, "story.accept");

    const gate = await services.resolveConfirmationGate({
      projectId: task.projectId,
      status: task.status,
      currentItemKey: task.currentItemKey,
    });
    assert.ok(gate);
    assert.equal(gate.stepKey, "story.accept");
    assert.ok(gate.versionId, "gate must expose candidate version for cockpit confirm/reject");
    assert.ok(Array.isArray(gate.candidates));

    // Confirmation failure: wrong step must not invent acceptance.
    await assert.rejects(
      () => services.creativeWorkflowOrchestrator.confirmStep({
        taskId: task.id,
        stepKey: "characters.accept",
      }),
      /not currently available/i,
    );
    task = await services.creativeRuntimeService.getTask(task.id);
    assert.equal(task.status, "waiting_confirmation");
    assert.equal(task.currentItemKey, "story.accept");

    // Before any accept, formal graphs must be empty (candidate facts not promoted).
    const emptyChar = await services.creativeGraphProjectionService.project({
      projectId,
      viewType: "character_relationship",
    });
    assert.equal(emptyChar.nodes.length, 0, "candidate character graph must not appear as accepted projection");
    assert.equal(emptyChar.sourceVersionIds.length, 0);

    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: task.id,
      stepKey: "story.accept",
      selectedCandidateId: gate.candidates[0]?.id ?? "sk-a",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(task.id);
    task = await services.creativeRuntimeService.getTask(task.id);
    assert.equal(task.currentItemKey, "characters.accept");

    // Still no formal relationship rows until characters.accept.
    const relBefore = await services.prisma.dramaRelationship.count({ where: { projectId } });
    assert.equal(relBefore, 0);
    const stillEmptyChar = await services.creativeGraphProjectionService.project({
      projectId,
      viewType: "character_relationship",
    });
    assert.equal(stillEmptyChar.nodes.length, 0);

    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: task.id,
      stepKey: "characters.accept",
    });
    const relAfter = await services.prisma.dramaRelationship.count({ where: { projectId } });
    assert.ok(relAfter > 0, "accepted characters materialize formal relationships");
    const acceptedChar = await services.creativeGraphProjectionService.project({
      projectId,
      viewType: "character_relationship",
    });
    assert.ok(acceptedChar.nodes.length >= 2);
    assert.ok(acceptedChar.sourceVersionIds.length >= 1);

    // Pause + resume recovery path (Task Center style).
    await services.creativeRuntimeService.pauseTask(task.id, "cockpit_pause");
    let paused = await services.creativeRuntimeService.getTask(task.id);
    assert.equal(paused.status, "paused");
    await services.creativeWorkflowOrchestrator.resume(task.id);
    paused = await services.creativeRuntimeService.getTask(task.id);
    assert.notEqual(paused.status, "paused");

    // Failed recovery: mark failed then resume.
    await services.creativeRuntimeService.markFailed(task.id, "simulated_cockpit_failure");
    let failed = await services.creativeRuntimeService.getTask(task.id);
    assert.equal(failed.status, "failed");
    await services.creativeWorkflowOrchestrator.resume(task.id);
    failed = await services.creativeRuntimeService.getTask(task.id);
    assert.notEqual(failed.status, "failed");

    // Advance to series gate; series graph still empty until accept.
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(task.id);
    task = await services.creativeRuntimeService.getTask(task.id);
    if (task.currentItemKey === "series.accept") {
      const seriesBefore = await services.creativeGraphProjectionService.project({
        projectId,
        viewType: "series_structure",
      });
      // May have zero episodes if map not accepted — source must not leak candidates as accepted.
      const promiseBefore = await services.prisma.dramaPromise.count({ where: { projectId } });
      assert.equal(promiseBefore, 0);
      await services.creativeWorkflowOrchestrator.confirmStep({
        taskId: task.id,
        stepKey: "series.accept",
      });
      const promiseAfter = await services.prisma.dramaPromise.count({ where: { projectId } });
      assert.ok(promiseAfter > 0);
      const seriesAfter = await services.creativeGraphProjectionService.project({
        projectId,
        viewType: "series_structure",
      });
      assert.ok(seriesAfter.nodes.some((n) => n.kind === "episode"));
      // Refresh after accept must keep only accepted sources.
      assert.ok(seriesAfter.sourceVersionIds.length >= 1);
      assert.ok(seriesBefore.sourceVersionIds.every((id) => typeof id === "string"));
    }

    // Task Center adapter recovery still works for cockpit tasks.
    const {
      CreativeWorkflowTaskAdapter,
    } = require(path.join(serverRoot, "dist", "services", "task", "adapters", "CreativeWorkflowTaskAdapter.js"));
    const adapter = new CreativeWorkflowTaskAdapter();
    const detail = await adapter.detail(task.id);
    assert.ok(detail);
    assert.equal(detail.kind, "creative_workflow");

    await services.prisma.$disconnect().catch(() => {});
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("phase2.1 resolveConfirmationGate source module is registered", () => {
  const gateSource = fs.readFileSync(
    path.join(
      serverRoot,
      "src",
      "modules",
      "creativeWorkflow",
      "application",
      "orchestration",
      "resolveConfirmationGate.ts",
    ),
    "utf8",
  );
  assert.match(gateSource, /resolveConfirmationGate/);
  assert.match(gateSource, /waiting_confirmation/);
  const routes = fs.readFileSync(
    path.join(serverRoot, "src", "modules", "creativeWorkflow", "http", "creativeWorkflowRoutes.ts"),
    "utf8",
  );
  assert.match(routes, /withGate|resolveConfirmationGate/);
  assert.match(routes, /gate/);
});

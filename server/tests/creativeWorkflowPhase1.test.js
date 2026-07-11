const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");

const repoRoot = path.resolve(__dirname, "..", "..");
const serverRoot = path.resolve(repoRoot, "server");

function pnpmExecutable() {
  return process.platform === "win32" ? "pnpm.cmd" : "pnpm";
}

function setupTempSqliteDatabase(tempDir) {
  const databasePath = path.join(tempDir, "creative-phase1.db");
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
    const detail = `${result.stdout || ""}
${result.stderr || ""}`;
    throw new Error(`prisma db push failed status=${result.status}
${detail}`);
  }
  return { databaseUrl, databasePath };
}

/** Apply the Phase 1 SQLite migration.sql onto a fresh empty database (migration path, not only db push). */
function applyPhase1SqliteMigration(tempDir) {
  const Database = require("better-sqlite3");
  const migrationPath = path.join(
    serverRoot,
    "src",
    "prisma",
    "migrations.sqlite",
    "20260711030000_creative_workflow_phase1",
    "migration.sql",
  );
  const sql = fs.readFileSync(migrationPath, "utf8");
  const databasePath = path.join(tempDir, "phase1-migration-only.db");
  fs.writeFileSync(databasePath, "");
  const db = new Database(databasePath);
  try {
    db.exec(sql);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all()
      .map((row) => row.name);
    for (const required of [
      "CreativeWorkflowTask",
      "CreativeRun",
      "CreativeStepRun",
      "CreativeCheckpoint",
      "CreativeEvent",
      "CreativeArtifact",
      "CreativeArtifactVersion",
      "CreativeDependency",
      "CreativeWorkflowDecision",
      "CreativeViewState",
      "DramaRelationship",
      "DramaPromise",
      "DramaStateEntry",
      "DramaScene",
    ]) {
      if (!tables.includes(required)) {
        throw new Error(`SQLite migration missing table ${required}; got ${tables.join(",")}`);
      }
    }
  } finally {
    db.close();
  }
  return databasePath;
}


async function loadServices(databaseUrl) {
  global.prisma = undefined;
  process.env.DATABASE_URL = databaseUrl;
  // Phase 2.2: live default is AI/prompt_registry; tests must opt into deterministic.
  process.env.CREATIVE_WORKFLOW_PROVIDER = "deterministic";
  // Clear prisma module cache so adapter reconnects to temp db.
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
    creativeArtifactService,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "CreativeArtifactService.js"));
  const {
    creativeRuntimeService,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "CreativeRuntimeService.js"));
  const {
    creativeGraphProjectionService,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "graph", "CreativeGraphProjectionService.js"));
  return {
    prisma,
    creativeWorkflowOrchestrator,
    creativeArtifactService,
    creativeRuntimeService,
    creativeGraphProjectionService,
  };
}

async function runFullSlice(services, projectId, title, idea) {
  const started = await services.creativeWorkflowOrchestrator.startVerticalSlice({
    projectId,
    title,
    idea,
  });
  let taskId = started.task.id;

  // intent + candidates until story.accept gate
  await services.creativeWorkflowOrchestrator.runUntilGateOrDone(taskId);
  let task = await services.creativeRuntimeService.getTask(taskId);
  assert.equal(task.status, "waiting_confirmation");
  assert.equal(task.currentItemKey, "story.accept");

  await services.creativeWorkflowOrchestrator.confirmStep({
    taskId,
    stepKey: "story.accept",
    selectedCandidateId: "sk-a",
  });
  await services.creativeWorkflowOrchestrator.runUntilGateOrDone(taskId);
  task = await services.creativeRuntimeService.getTask(taskId);
  assert.equal(task.currentItemKey, "characters.accept");

  await services.creativeWorkflowOrchestrator.confirmStep({
    taskId,
    stepKey: "characters.accept",
  });
  await services.creativeWorkflowOrchestrator.runUntilGateOrDone(taskId);
  task = await services.creativeRuntimeService.getTask(taskId);
  assert.equal(task.currentItemKey, "series.accept");

  await services.creativeWorkflowOrchestrator.confirmStep({
    taskId,
    stepKey: "series.accept",
  });
  await services.creativeWorkflowOrchestrator.runUntilGateOrDone(taskId);
  task = await services.creativeRuntimeService.getTask(taskId);
  assert.equal(task.currentItemKey, "episode.accept");

  // Before accept: formal state must be empty
  const proposedBefore = await services.prisma.dramaStateEntry.count({
    where: { projectId, status: "accepted" },
  });
  assert.equal(proposedBefore, 0, "no accepted state before script accept");

  await services.creativeWorkflowOrchestrator.confirmStep({
    taskId,
    stepKey: "episode.accept",
  });
  await services.creativeWorkflowOrchestrator.runUntilGateOrDone(taskId);
  task = await services.creativeRuntimeService.getTask(taskId);
  assert.equal(task.status, "succeeded");

  return taskId;
}

test("phase1 creative workflow vertical slice + recovery + stale + graphs", async (t) => {
  const tempRoot = path.join(serverRoot, ".tmp");
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "cw-phase1-"));
  const ownedPaths = [];
  try {
    // Prove SQLite migration.sql executes on a fresh DB (not only prisma db push).
    const migrationOnlyPath = applyPhase1SqliteMigration(tempDir);
    ownedPaths.push(migrationOnlyPath);

    const { databaseUrl, databasePath } = setupTempSqliteDatabase(tempDir);
    ownedPaths.push(databasePath);
    const services = await loadServices(databaseUrl);
    const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;

    // 1) Full vertical slice
    const taskId = await runFullSlice(
      services,
      projectId,
      "半份合同",
      "被排挤的职员拿着半份合同追查真相",
    );

    // 2) Export markdown/json same accepted version
    const exp = await services.creativeWorkflowOrchestrator.buildExportPackage(projectId);
    assert.ok(exp.markdown.includes("旧把柄") || exp.markdown.includes("林澈"));
    assert.equal(exp.acceptedScriptVersionId, exp.json.sourceVersions.scriptVersionId);
    assert.equal(exp.acceptedScriptContentHash, exp.json.sourceVersions.scriptContentHash);
    assert.ok(exp.json.script);

    // state commit traceable
    const stateRows = await services.prisma.dramaStateEntry.findMany({ where: { projectId } });
    assert.ok(stateRows.length >= 1);
    assert.ok(stateRows.every((r) => r.status === "accepted"));
    assert.ok(stateRows.every((r) => r.sourceArtifactVersionId === exp.acceptedScriptVersionId));
    assert.ok(stateRows.every((r) => r.decisionId));

    const stateDecision = await services.prisma.creativeWorkflowDecision.findFirst({
      where: { projectId, decisionType: "state_commit" },
    });
    assert.ok(stateDecision);

    // 3) Idempotency: re-running beginStep with same key does not duplicate
    const stepCountBefore = await services.prisma.creativeStepRun.count({ where: { taskId } });
    const task = await services.creativeRuntimeService.getTask(taskId);
    const run = task.runs[0];
    const again = await services.creativeRuntimeService.beginStep({
      taskId,
      runId: run.id,
      projectId,
      stepKey: "intake.normalize",
      idempotencyKey: `${taskId}:intake.normalize:v1`,
    });
    assert.equal(again.replayed, true);
    const stepCountAfter = await services.prisma.creativeStepRun.count({ where: { taskId } });
    assert.equal(stepCountBefore, stepCountAfter);

    // 4) Stale propagation
    const kernel = await services.creativeArtifactService.getAcceptedVersion(
      projectId,
      services.creativeArtifactService.stableKeyFor("StoryKernel"),
    );
    assert.ok(kernel);
    const staleIds = await services.creativeArtifactService.markDependentsStale(kernel.id);
    assert.ok(staleIds.length >= 1, "downstream should become stale");
    const staleVersions = await services.prisma.creativeArtifactVersion.findMany({
      where: { id: { in: staleIds } },
    });
    assert.ok(staleVersions.every((v) => v.status === "stale"));

    // 5) Graph projections from authoritative data
    const charGraph = await services.creativeGraphProjectionService.project({
      projectId,
      viewType: "character_relationship",
      episodeSnapshot: 1,
    });
    assert.ok(charGraph.nodes.length >= 2);
    assert.ok(charGraph.edges.length >= 1);
    assert.ok(charGraph.nodes.every((n) => n.id && n.kind));
    assert.ok(charGraph.edges.every((e) => e.id && e.fromNodeId && e.toNodeId));

    const world1 = await services.creativeGraphProjectionService.project({
      projectId,
      viewType: "storyworld",
      episodeSnapshot: 1,
    });
    const world2 = await services.creativeGraphProjectionService.project({
      projectId,
      viewType: "storyworld",
      episodeSnapshot: 2,
    });
    assert.ok(world1.nodes.length >= 1);
    // episode filter can change node set
    assert.ok(Array.isArray(world2.nodes));

    const series = await services.creativeGraphProjectionService.project({
      projectId,
      viewType: "series_structure",
      episodeSnapshot: 2,
    });
    assert.ok(series.nodes.some((n) => n.kind === "episode"));
    assert.ok(series.nodes.some((n) => n.kind === "promise"));
    assert.ok(series.edges.some((e) => e.kind === "sequence" || e.kind === "setup" || e.kind === "advance" || e.kind === "payoff"));

    // 6) View state isolation + rebuild
    const view = await services.creativeGraphProjectionService.getOrCreateViewState({
      projectId,
      viewType: "character_relationship",
    });
    assert.ok(Object.keys(view.layout).length >= 1);
    await services.creativeGraphProjectionService.saveViewState({
      projectId,
      viewType: "character_relationship",
      layout: { "character:char-protagonist": { x: 1, y: 2 } },
      focusNodeId: "character:char-protagonist",
      episodeSnapshot: 1,
    });
    const saved = await services.creativeGraphProjectionService.getOrCreateViewState({
      projectId,
      viewType: "character_relationship",
    });
    assert.equal(saved.focusNodeId, "character:char-protagonist");
    assert.equal(saved.layout["character:char-protagonist"].x, 1);

    // story facts untouched by view state
    const relCount = await services.prisma.dramaRelationship.count({ where: { projectId } });
    await services.creativeGraphProjectionService.deleteViewState(projectId, "character_relationship");
    const relCountAfter = await services.prisma.dramaRelationship.count({ where: { projectId } });
    assert.equal(relCount, relCountAfter);
    const rebuilt = await services.creativeGraphProjectionService.rebuildDefaultViewState(
      projectId,
      "character_relationship",
    );
    assert.ok(Object.keys(rebuilt.layout).length >= 1);
    assert.notEqual(rebuilt.layout["character:char-protagonist"]?.x, 1);

    // 7) Reject boundary: cannot accept stale
    await assert.rejects(
      () => services.creativeArtifactService.acceptVersion({
        projectId,
        versionId: staleIds[0],
      }),
      /stale/i,
    );

    // 8) State commit blocked without accept — fresh mini project
    const projectId2 = `proj_${crypto.randomBytes(4).toString("hex")}`;
    const started2 = await services.creativeWorkflowOrchestrator.startVerticalSlice({
      projectId: projectId2,
      title: "阻断测试",
      idea: "未接受剧本不得写状态",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started2.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started2.task.id,
      stepKey: "story.accept",
      selectedCandidateId: "sk-b",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started2.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started2.task.id,
      stepKey: "characters.accept",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started2.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started2.task.id,
      stepKey: "series.accept",
    });
    // generate through draft/feedback but do NOT accept episode
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started2.task.id);
    const t2 = await services.creativeRuntimeService.getTask(started2.task.id);
    assert.equal(t2.currentItemKey, "episode.accept");
    const acceptedState = await services.prisma.dramaStateEntry.count({
      where: { projectId: projectId2, status: "accepted" },
    });
    assert.equal(acceptedState, 0);

    // Force commit_state should fail
    const run2 = t2.runs[0];
    const blocked = await services.creativeWorkflowOrchestrator.executeGenerationStep({
      taskId: t2.id,
      runId: run2.id,
      projectId: projectId2,
      stepKey: "episode.commit_state",
    });
    assert.equal(blocked.status, "failed");
    assert.match(String(blocked.error || ""), /not accepted|blocked/i);
    const stillNoState = await services.prisma.dramaStateEntry.count({
      where: { projectId: projectId2, status: "accepted" },
    });
    assert.equal(stillNoState, 0);

    // 9) Pause / fail / resume on a third flow mid-way
    const projectId3 = `proj_${crypto.randomBytes(4).toString("hex")}`;
    const started3 = await services.creativeWorkflowOrchestrator.startVerticalSlice({
      projectId: projectId3,
      title: "恢复测试",
      idea: "中断后从检查点继续",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started3.task.id);
    await services.creativeRuntimeService.pauseTask(started3.task.id, "simulated_restart");
    let paused = await services.creativeRuntimeService.getTask(started3.task.id);
    assert.equal(paused.status, "paused");
    const resumeTarget = await services.creativeRuntimeService.resolveResumeTarget(started3.task.id);
    assert.ok(resumeTarget?.stepKey);

    // simulate new process by reloading services against same db
    const services2 = await loadServices(databaseUrl);
    await services2.creativeWorkflowOrchestrator.resume(started3.task.id);
    await services2.creativeWorkflowOrchestrator.confirmStep({
      taskId: started3.task.id,
      stepKey: "story.accept",
      selectedCandidateId: "sk-c",
    });
    await services2.creativeWorkflowOrchestrator.runUntilGateOrDone(started3.task.id);
    await services2.creativeWorkflowOrchestrator.confirmStep({
      taskId: started3.task.id,
      stepKey: "characters.accept",
    });
    await services2.creativeWorkflowOrchestrator.runUntilGateOrDone(started3.task.id);
    await services2.creativeWorkflowOrchestrator.confirmStep({
      taskId: started3.task.id,
      stepKey: "series.accept",
    });
    await services2.creativeWorkflowOrchestrator.runUntilGateOrDone(started3.task.id);
    await services2.creativeWorkflowOrchestrator.confirmStep({
      taskId: started3.task.id,
      stepKey: "episode.accept",
    });
    await services2.creativeWorkflowOrchestrator.runUntilGateOrDone(started3.task.id);
    const done3 = await services2.creativeRuntimeService.getTask(started3.task.id);
    assert.equal(done3.status, "succeeded");
    const exp3 = await services2.creativeWorkflowOrchestrator.buildExportPackage(projectId3);
    assert.equal(exp3.acceptedScriptVersionId, exp3.json.sourceVersions.scriptVersionId);

    // 10) Task center adapter: paused is explicit, filterable, not queued, resumable, not archivable
    const {
      CreativeWorkflowTaskAdapter,
    } = require(path.join(serverRoot, "dist", "services", "task", "adapters", "CreativeWorkflowTaskAdapter.js"));
    const adapter = new CreativeWorkflowTaskAdapter();
    const listed = await adapter.list({ take: 20 });
    assert.ok(listed.some((item) => item.kind === "creative_workflow"));
    const detail = await adapter.detail(taskId);
    assert.ok(detail);
    assert.equal(detail.kind, "creative_workflow");

    const projectId4 = `proj_${crypto.randomBytes(4).toString("hex")}`;
    const started4 = await services.creativeWorkflowOrchestrator.startVerticalSlice({
      projectId: projectId4,
      title: "暂停状态投影",
      idea: "验证 Task Center paused 语义",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started4.task.id);
    await services.creativeRuntimeService.pauseTask(started4.task.id, "task_center_paused_projection");
    const pausedDetail = await adapter.detail(started4.task.id);
    assert.ok(pausedDetail);
    assert.equal(pausedDetail.status, "paused");
    assert.notEqual(pausedDetail.status, "queued");
    assert.equal(pausedDetail.resumeAction, "继续创作");

    const pausedList = await adapter.list({ status: "paused", take: 50 });
    assert.ok(pausedList.some((item) => item.id === started4.task.id), "paused filter must include paused task");
    const queuedList = await adapter.list({ status: "queued", take: 50 });
    assert.ok(!queuedList.some((item) => item.id === started4.task.id), "queued filter must exclude paused task");

    await assert.rejects(
      () => adapter.archive(started4.task.id),
      /归档|archivable|ended/i,
    );

    const {
      taskCenterService,
    } = require(path.join(serverRoot, "dist", "services", "task", "TaskCenterService.js"));
    const overview = await taskCenterService.getOverview();
    assert.ok(typeof overview.pausedCount === "number");
    assert.ok(overview.pausedCount >= 1, "overview must count paused explicitly");
    // paused must not inflate queued solely due to mapping — at least this paused row is not queued
    const overviewQueued = await adapter.list({ status: "queued", take: 100 });
    assert.ok(!overviewQueued.some((item) => item.id === started4.task.id));

    const resumed = await adapter.retry(started4.task.id);
    assert.ok(resumed);
    assert.notEqual(resumed.status, "paused");
    const afterResume = await services.creativeRuntimeService.getTask(started4.task.id);
    assert.notEqual(afterResume.status, "paused");

    await services.prisma.$disconnect().catch(() => {});
    await services2.prisma.$disconnect().catch(() => {});
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("phase1 schema models exist after prisma generate", () => {
  const schema = fs.readFileSync(path.join(serverRoot, "src", "prisma", "schema.sqlite.prisma"), "utf8");
  for (const model of [
    "CreativeWorkflowTask",
    "CreativeRun",
    "CreativeStepRun",
    "CreativeCheckpoint",
    "CreativeEvent",
    "CreativeArtifact",
    "CreativeArtifactVersion",
    "CreativeDependency",
    "CreativeWorkflowDecision",
    "CreativeViewState",
    "DramaRelationship",
    "DramaPromise",
    "DramaStateEntry",
    "DramaScene",
  ]) {
    assert.match(schema, new RegExp(`model ${model}`));
  }
});


test("phase1 postgres migration is not a sqlite copy and uses pg-valid types", () => {
  const pgPath = path.join(
    serverRoot,
    "src",
    "prisma",
    "migrations",
    "20260711030000_creative_workflow_phase1",
    "migration.sql",
  );
  const sqlitePath = path.join(
    serverRoot,
    "src",
    "prisma",
    "migrations.sqlite",
    "20260711030000_creative_workflow_phase1",
    "migration.sql",
  );
  const pg = fs.readFileSync(pgPath, "utf8");
  const sqlite = fs.readFileSync(sqlitePath, "utf8");

  assert.notEqual(pg, sqlite, "PostgreSQL migration must not be byte-identical to SQLite migration");
  assert.doesNotMatch(pg, /\bDATETIME\b/, "PostgreSQL migration must not use SQLite DATETIME");
  assert.match(pg, /TIMESTAMP\(3\)/, "PostgreSQL migration must use TIMESTAMP(3)");
  assert.match(pg, /\bBOOLEAN\b/, "PostgreSQL migration must declare BOOLEAN columns");
  assert.match(pg, /DOUBLE PRECISION/, "PostgreSQL migration must use DOUBLE PRECISION for floats");
  assert.match(pg, /CONSTRAINT "CreativeWorkflowTask_pkey" PRIMARY KEY/, "PostgreSQL primary keys use named constraints");
  assert.match(pg, /ADD CONSTRAINT "CreativeRun_taskId_fkey"/, "PostgreSQL foreign keys are ALTER TABLE constraints");

  for (const table of [
    "CreativeWorkflowTask",
    "CreativeRun",
    "CreativeStepRun",
    "CreativeCheckpoint",
    "CreativeEvent",
    "CreativeArtifact",
    "CreativeArtifactVersion",
    "CreativeDependency",
    "CreativeWorkflowDecision",
    "CreativeViewState",
    "DramaRelationship",
    "DramaPromise",
    "DramaStateEntry",
    "DramaScene",
  ]) {
    assert.match(pg, new RegExp(`CREATE TABLE "${table}"`));
  }

  // Index coverage for core lookup paths
  assert.match(pg, /CREATE INDEX "CreativeWorkflowTask_status_updatedAt_idx"/);
  assert.match(pg, /CREATE UNIQUE INDEX "CreativeStepRun_idempotencyKey_key"/);
  assert.match(pg, /CREATE UNIQUE INDEX "CreativeArtifact_projectType_projectId_stableKey_key"/);
  assert.match(pg, /CREATE INDEX "DramaRelationship_projectId_validFromEpisode_idx"/);

  // Fail closed: no SQLite inline PRIMARY KEY style on first column for new tables
  assert.doesNotMatch(pg, /"id" TEXT NOT NULL PRIMARY KEY/);
});

test("phase1 sqlite migration.sql executes on empty sqlite database", () => {
  const tempRoot = path.join(serverRoot, ".tmp");
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "cw-mig-"));
  try {
    const dbPath = applyPhase1SqliteMigration(tempDir);
    assert.ok(fs.existsSync(dbPath));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("phase1 confirmation gates, candidate projections, and version writes stay isolated", async () => {
  const tempRoot = path.join(serverRoot, ".tmp");
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "cw-boundary-"));
  try {
    const { databaseUrl } = setupTempSqliteDatabase(tempDir);
    const services = await loadServices(databaseUrl);
    const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;
    const started = await services.creativeWorkflowOrchestrator.startVerticalSlice({
      projectId,
      title: "确认门边界",
      idea: "确认顺序和候选事实都不能绕过",
    });

    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    await assert.rejects(
      () => services.creativeWorkflowOrchestrator.confirmStep({
        taskId: started.task.id,
        stepKey: "characters.accept",
      }),
      /not currently available/i,
    );

    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "story.accept",
      selectedCandidateId: "sk-a",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    const beforeCharacterAccept = await services.prisma.dramaRelationship.count({ where: { projectId } });
    assert.equal(beforeCharacterAccept, 0, "candidate relationships must not enter the formal projection");

    const storyArtifact = await services.prisma.creativeArtifact.findUnique({
      where: {
        projectType_projectId_stableKey: {
          projectType: "drama",
          projectId,
          stableKey: "story.kernel",
        },
      },
    });
    await assert.rejects(
      () => services.creativeWorkflowOrchestrator.confirmStep({
        taskId: started.task.id,
        stepKey: "characters.accept",
        versionId: storyArtifact.currentAcceptedVersionId,
      }),
      /No version to accept/i,
    );

    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "characters.accept",
    });
    const afterCharacterAccept = await services.prisma.dramaRelationship.count({ where: { projectId } });
    assert.ok(afterCharacterAccept > 0, "accepted character graph should materialize relationships");

    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    const beforeSeriesAccept = await services.prisma.dramaPromise.count({ where: { projectId } });
    assert.equal(beforeSeriesAccept, 0, "candidate promises must not enter the formal projection");
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "series.accept",
    });
    const afterSeriesAccept = await services.prisma.dramaPromise.count({ where: { projectId } });
    assert.ok(afterSeriesAccept > 0, "accepted episode map should materialize promises");

    await assert.rejects(
      () => services.creativeArtifactService.createVersion({
        projectId,
        artifactType: "TransactionProbe",
        stableKey: "transaction.probe",
        content: { artifactType: "TransactionProbe" },
        dependsOnVersionIds: ["missing-upstream-version"],
      }),
    );
    const rolledBackArtifact = await services.prisma.creativeArtifact.findUnique({
      where: {
        projectType_projectId_stableKey: {
          projectType: "drama",
          projectId,
          stableKey: "transaction.probe",
        },
      },
    });
    assert.equal(rolledBackArtifact, null, "failed dependency write must roll back the new artifact version");

    await services.prisma.$disconnect().catch(() => {});
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

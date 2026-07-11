/**
 * Phase 2.2: Prompt Registry provider, AI-first default, fail-closed generation,
 * and candidate isolation (no silent deterministic product fallback).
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
  const databasePath = path.join(tempDir, "creative-phase2-2.db");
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

function clearServerDistCache() {
  for (const key of Object.keys(require.cache)) {
    if (key.includes(`${path.sep}server${path.sep}dist${path.sep}`)) {
      delete require.cache[key];
    }
  }
}

async function loadCreativeModules(databaseUrl, providerMode) {
  global.prisma = undefined;
  process.env.DATABASE_URL = databaseUrl;
  if (providerMode === "deterministic") {
    process.env.CREATIVE_WORKFLOW_PROVIDER = "deterministic";
  } else if (providerMode === "unset") {
    delete process.env.CREATIVE_WORKFLOW_PROVIDER;
  } else if (providerMode) {
    process.env.CREATIVE_WORKFLOW_PROVIDER = providerMode;
  }
  clearServerDistCache();

  const { prisma } = require(path.join(serverRoot, "dist", "db", "prisma.js"));
  const providerResolve = require(path.join(
    serverRoot,
    "dist",
    "modules",
    "creativeWorkflow",
    "application",
    "providers",
    "resolveCreativeGenerationProvider.js",
  ));
  const {
    creativeWorkflowOrchestrator,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "CreativeWorkflowOrchestrator.js"));
  const {
    creativeRuntimeService,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "CreativeRuntimeService.js"));
  const {
    creativeArtifactService,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "CreativeArtifactService.js"));
  const {
    creativeGraphProjectionService,
  } = require(path.join(serverRoot, "dist", "modules", "creativeWorkflow", "application", "graph", "CreativeGraphProjectionService.js"));
  const promptRunner = require(path.join(serverRoot, "dist", "prompting", "core", "promptRunner.js"));
  const registry = require(path.join(serverRoot, "dist", "prompting", "registry.js"));
  const schemas = require(path.join(
    serverRoot,
    "dist",
    "prompting",
    "prompts",
    "drama",
    "creativeWorkflow.promptSchemas.js",
  ));
  const prompts = require(path.join(
    serverRoot,
    "dist",
    "prompting",
    "prompts",
    "drama",
    "creativeWorkflow.prompts.js",
  ));

  return {
    prisma,
    providerResolve,
    creativeWorkflowOrchestrator,
    creativeRuntimeService,
    creativeArtifactService,
    creativeGraphProjectionService,
    promptRunner,
    registry,
    schemas,
    prompts,
  };
}

async function listProjectVersions(prisma, projectId) {
  return prisma.creativeArtifactVersion.findMany({
    where: { artifact: { projectId } },
    include: { artifact: true },
  });
}

test("phase2.2 creative prompt assets are registered with planner/writer/review/state_resolution routes", () => {
  clearServerDistCache();
  const registry = require(path.join(serverRoot, "dist", "prompting", "registry.js"));
  const prompts = require(path.join(
    serverRoot,
    "dist",
    "prompting",
    "prompts",
    "drama",
    "creativeWorkflow.prompts.js",
  ));

  const expected = {
    "drama.creative.intake.normalize": "planner",
    "drama.creative.story.generate_candidates": "planner",
    "drama.creative.characters.generate": "planner",
    "drama.creative.series.generate_episode_map": "planner",
    "drama.creative.episode.build_contract": "planner",
    "drama.creative.episode.plan_scenes": "planner",
    "drama.creative.episode.draft_script": "writer",
    "drama.creative.episode.feedback": "review",
    "drama.creative.episode.extract_state_delta": "state_resolution",
  };

  for (const [id, taskType] of Object.entries(expected)) {
    const asset = registry.getRegisteredPromptAsset(id, "v1");
    assert.ok(asset, `missing registered asset ${id}@v1`);
    assert.equal(asset.taskType, taskType);
    assert.equal(asset.mode, "structured");
    assert.ok(asset.outputSchema);
  }

  assert.equal(
    Object.keys(prompts.CREATIVE_WORKFLOW_PROMPT_BY_STEP).length,
    9,
    "nine AI generation steps mapped (extract_state_delta, not commit_state)",
  );
  assert.ok(prompts.CREATIVE_WORKFLOW_PROMPT_BY_STEP["episode.extract_state_delta"]);
  assert.equal(prompts.CREATIVE_WORKFLOW_PROMPT_BY_STEP["episode.commit_state"], undefined);
});

test("phase2.2 schemas reject wrong artifactType and missing critical fields", () => {
  clearServerDistCache();
  const schemas = require(path.join(
    serverRoot,
    "dist",
    "prompting",
    "prompts",
    "drama",
    "creativeWorkflow.promptSchemas.js",
  ));

  assert.throws(
    () => schemas.creativeProjectIntentSchema.parse({
      artifactType: "StoryKernel",
      idea: "x",
      audience: "a",
      tone: "t",
      constraints: ["c"],
      targetEpisodes: 3,
    }),
  );

  assert.throws(
    () => schemas.creativeStoryKernelCandidatesSchema.parse({
      artifactType: "StoryKernelCandidates",
      candidates: [{ id: "only-one" }],
    }),
  );

  const ok = schemas.creativeProjectIntentSchema.parse({
    artifactType: "ProjectIntent",
    idea: "半份合同",
    audience: "短剧新手观众",
    tone: "快节奏",
    constraints: ["行动驱动"],
    targetEpisodes: 3,
  });
  assert.equal(ok.artifactType, "ProjectIntent");
});

test("phase2.2 live default is prompt_registry; deterministic only via explicit env/test injection", () => {
  clearServerDistCache();
  const providerResolve = require(path.join(
    serverRoot,
    "dist",
    "modules",
    "creativeWorkflow",
    "application",
    "providers",
    "resolveCreativeGenerationProvider.js",
  ));
  providerResolve.setCreativeGenerationProviderForTests(null);

  assert.equal(
    providerResolve.resolveCreativeProviderKindFromEnv({}),
    "prompt_registry",
  );
  assert.equal(
    providerResolve.resolveCreativeProviderKindFromEnv({ NODE_ENV: "test" }),
    "prompt_registry",
    "NODE_ENV=test alone must not force deterministic product fallback",
  );
  assert.equal(
    providerResolve.resolveCreativeProviderKindFromEnv({ CREATIVE_WORKFLOW_PROVIDER: "fake" }),
    "deterministic",
  );
  assert.equal(
    providerResolve.resolveCreativeProviderKindFromEnv({ CREATIVE_WORKFLOW_PROVIDER: "deterministic" }),
    "deterministic",
  );

  delete process.env.CREATIVE_WORKFLOW_PROVIDER;
  clearServerDistCache();
  const again = require(path.join(
    serverRoot,
    "dist",
    "modules",
    "creativeWorkflow",
    "application",
    "providers",
    "resolveCreativeGenerationProvider.js",
  ));
  again.setCreativeGenerationProviderForTests(null);
  assert.equal(again.getCreativeGenerationProvider().kind, "prompt_registry");
});

test("phase2.2 prompt-registry provider fail-closed: model/route failure keeps recoverable failed task, no candidate leak", async () => {
  const tempRoot = path.join(serverRoot, ".tmp");
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "cw-phase2-2-fail-"));
  try {
    const { databaseUrl } = setupTempSqliteDatabase(tempDir);
    delete process.env.CREATIVE_WORKFLOW_PROVIDER;
    const services = await loadCreativeModules(databaseUrl, "unset");
    services.providerResolve.setCreativeGenerationProviderForTests(null);

    services.promptRunner.setPromptRunnerStructuredInvokerForTests(async () => {
      throw new Error("simulated model route failure: no usable provider");
    });

    try {
      assert.equal(services.providerResolve.getCreativeGenerationProvider().kind, "prompt_registry");

      const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;
      const started = await services.creativeWorkflowOrchestrator.startVerticalSlice({
        projectId,
        title: "失败关闭",
        idea: "模型失败不得伪造成功",
      });
      const runPolicy = JSON.parse(started.run.policyJson);
      assert.equal(runPolicy.provider, "prompt_registry");
      assert.equal(runPolicy.aiFirst, true);

      await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
      const task = await services.creativeRuntimeService.getTask(started.task.id);
      assert.equal(task.status, "failed");
      assert.match(String(task.lastError || ""), /simulated model route failure|no usable provider/i);

      const versions = await listProjectVersions(services.prisma, projectId);
      assert.equal(versions.length, 0, "failed generation must not persist candidate versions");

      const relationships = await services.prisma.dramaRelationship.count({ where: { projectId } });
      const states = await services.prisma.dramaStateEntry.count({ where: { projectId } });
      assert.equal(relationships, 0);
      assert.equal(states, 0);

      const resume = await services.creativeRuntimeService.resolveResumeTarget(started.task.id);
      assert.ok(resume?.stepKey);
    } finally {
      services.promptRunner.setPromptRunnerStructuredInvokerForTests();
      services.providerResolve.setCreativeGenerationProviderForTests(null);
      await services.prisma.$disconnect().catch(() => {});
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("phase2.2 fake prompt-runner provider produces candidates only; accept gate still required for formal facts", async () => {
  const tempRoot = path.join(serverRoot, ".tmp");
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "cw-phase2-2-fake-"));
  try {
    const { databaseUrl } = setupTempSqliteDatabase(tempDir);
    delete process.env.CREATIVE_WORKFLOW_PROVIDER;
    const services = await loadCreativeModules(databaseUrl, "unset");
    services.providerResolve.setCreativeGenerationProviderForTests(null);

    const fixtureByStep = {
      "intake.normalize": {
        artifactType: "ProjectIntent",
        idea: "模型假调用",
        audience: "新手",
        tone: "快节奏",
        constraints: ["行动驱动"],
        targetEpisodes: 3,
      },
      "story.generate_candidates": {
        artifactType: "StoryKernelCandidates",
        candidates: [
          {
            id: "sk-a",
            title: "假调用·A",
            engine: "e",
            protagonistWant: "w",
            opposition: "o",
            method: "m",
            cost: "c",
            relationshipHeat: "r",
            endingDirection: "end",
          },
          {
            id: "sk-b",
            title: "假调用·B",
            engine: "e2",
            protagonistWant: "w2",
            opposition: "o2",
            method: "m2",
            cost: "c2",
            relationshipHeat: "r2",
            endingDirection: "end2",
          },
        ],
      },
      "characters.generate": {
        artifactType: "CharacterRelationshipGraph",
        characters: [
          {
            key: "char-protagonist",
            name: "甲",
            role: "protagonist",
            surfaceGoal: "g",
            deepNeed: "n",
            fear: "f",
            secret: "s",
            method: "m",
            bottomLine: "b",
            voice: "v",
            visual: "vis",
          },
          {
            key: "char-antagonist",
            name: "乙",
            role: "antagonist",
            surfaceGoal: "g",
            deepNeed: "n",
            fear: "f",
            secret: "s",
            method: "m",
            bottomLine: "b",
            voice: "v",
            visual: "vis",
          },
        ],
        relationships: [
          {
            from: "char-protagonist",
            to: "char-antagonist",
            surfaceRelation: "对手",
            hiddenRelation: "旧怨",
            powerBalance: 0,
            trustLevel: 0.1,
            knowledgeAsymmetry: "信息差",
            currentPhase: "对峙",
            secret: "s",
            tensionSource: "权力",
            validFromEpisode: 1,
          },
        ],
      },
    };

    services.promptRunner.setPromptRunnerStructuredInvokerForTests(async (input) => {
      const promptId = input.promptMeta?.promptId || "";
      const stepKey = Object.keys(services.prompts.CREATIVE_WORKFLOW_PROMPT_BY_STEP).find(
        (key) => services.prompts.CREATIVE_WORKFLOW_PROMPT_BY_STEP[key].id === promptId,
      );
      const fixture = fixtureByStep[stepKey];
      if (!fixture) {
        throw new Error(`unexpected prompt in this test: ${promptId}`);
      }
      return {
        data: fixture,
        provider: "deepseek",
        model: "deepseek-chat",
        tokenUsage: { promptTokens: 11, completionTokens: 22, totalTokens: 33 },
        repairUsed: false,
        repairAttempts: 0,
        diagnostics: {
          strategy: "json_object",
          profile: { provider: "test", model: "fake" },
          reasoningForcedOff: false,
          fallbackAvailable: false,
          fallbackUsed: false,
          errorCategory: null,
        },
      };
    });

    try {
      const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;
      const started = await services.creativeWorkflowOrchestrator.startVerticalSlice({
        projectId,
        title: "候选隔离",
        idea: "假调用只写候选",
      });

      await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
      let task = await services.creativeRuntimeService.getTask(started.task.id);
      assert.equal(task.status, "waiting_confirmation");
      assert.equal(task.currentItemKey, "story.accept");

      const candidateVersions = await listProjectVersions(services.prisma, projectId);
      assert.ok(candidateVersions.length >= 2);
      assert.ok(candidateVersions.every((v) => v.status === "ready_for_review" || v.status === "candidate"));
      assert.ok(candidateVersions.every((v) => v.status !== "accepted"));
      assert.ok(
        candidateVersions.every((v) => v.modelRoute === "deepseek/deepseek-chat"),
        "route-resolved provider/model must be persisted on every generated candidate",
      );

      assert.equal(await services.prisma.dramaRelationship.count({ where: { projectId } }), 0);
      assert.equal(await services.prisma.dramaStateEntry.count({ where: { projectId } }), 0);

      const graph = await services.creativeGraphProjectionService.project({
        projectId,
        viewType: "character_relationship",
        episodeSnapshot: 1,
      });
      assert.equal(graph.nodes.length, 0, "accepted-only graph before character accept");

      await services.creativeWorkflowOrchestrator.confirmStep({
        taskId: started.task.id,
        stepKey: "story.accept",
        selectedCandidateId: "sk-a",
      });
      await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
      task = await services.creativeRuntimeService.getTask(started.task.id);
      assert.equal(task.currentItemKey, "characters.accept");
      assert.equal(await services.prisma.dramaRelationship.count({ where: { projectId } }), 0);

      const afterCharGen = await listProjectVersions(services.prisma, projectId);
      const charGraphVersions = afterCharGen.filter((v) =>
        String(v.artifact?.artifactType || "").includes("Character"),
      );
      assert.ok(charGraphVersions.length >= 1, "character graph candidate should exist");
      assert.ok(
        charGraphVersions.every((v) => v.status === "ready_for_review" || v.status === "candidate"),
        "character graph must remain candidate until characters.accept",
      );
      assert.equal(await services.prisma.dramaRelationship.count({ where: { projectId } }), 0);
    } finally {
      services.promptRunner.setPromptRunnerStructuredInvokerForTests();
      services.providerResolve.setCreativeGenerationProviderForTests(null);
      await services.prisma.$disconnect().catch(() => {});
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("phase2.2 explicit deterministic still completes vertical slice regression", async () => {
  const tempRoot = path.join(serverRoot, ".tmp");
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "cw-phase2-2-det-"));
  try {
    const { databaseUrl } = setupTempSqliteDatabase(tempDir);
    const services = await loadCreativeModules(databaseUrl, "deterministic");
    services.providerResolve.setCreativeGenerationProviderForTests(null);
    assert.equal(services.providerResolve.getCreativeGenerationProvider().kind, "deterministic");

    const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;
    const started = await services.creativeWorkflowOrchestrator.startVerticalSlice({
      projectId,
      title: "显式 deterministic",
      idea: "测试适配器",
    });
    const policy = JSON.parse(started.run.policyJson);
    assert.equal(policy.provider, "deterministic");
    assert.equal(policy.aiFirst, false);

    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "story.accept",
      selectedCandidateId: "sk-a",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "characters.accept",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "series.accept",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "episode.accept",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    const done = await services.creativeRuntimeService.getTask(started.task.id);
    assert.equal(done.status, "succeeded");

    const exp = await services.creativeWorkflowOrchestrator.buildExportPackage(projectId);
    assert.equal(exp.acceptedScriptVersionId, exp.json.sourceVersions.scriptVersionId);

    await services.prisma.$disconnect().catch(() => {});
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});



test("phase2.2 R1 upstream context reaches prompt runner", async () => {
  const tempRoot = path.join(serverRoot, ".tmp");
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "cw-phase2-2-ctx-"));
  try {
    const { databaseUrl } = setupTempSqliteDatabase(tempDir);
    delete process.env.CREATIVE_WORKFLOW_PROVIDER;
    const services = await loadCreativeModules(databaseUrl, "unset");
    services.providerResolve.setCreativeGenerationProviderForTests(null);

    const seen = [];
    services.promptRunner.setPromptRunnerStructuredInvokerForTests(async (input) => {
      const promptId = input.promptMeta?.promptId || "";
      const messageText = (input.messages || [])
        .map((m) => {
          const c = m?.content ?? m?.kwargs?.content ?? "";
          return typeof c === "string" ? c : JSON.stringify(c);
        })
        .join("\n");
      seen.push({ promptId, messageText });

      if (promptId.endsWith("intake.normalize") || promptId === "drama.creative.intake.normalize") {
        return {
          data: {
            artifactType: "ProjectIntent",
            idea: "上下文测试",
            audience: "新手",
            tone: "快",
            constraints: ["行动"],
            targetEpisodes: 3,
          },
          tokenUsage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
          repairUsed: false,
          repairAttempts: 0,
          diagnostics: {
            strategy: "json_object",
            profile: { provider: "test", model: "fake" },
            reasoningForcedOff: false,
            fallbackAvailable: false,
            fallbackUsed: false,
            errorCategory: null,
          },
        };
      }
      if (promptId.includes("story.generate_candidates")) {
        assert.match(messageText, /ProjectIntent|上游制品/, "story prompt messages must include upstream context");
        assert.match(messageText, /artifactType|targetEpisodes|constraints/, "upstream content must be embedded");
        return {
          data: {
            artifactType: "StoryKernelCandidates",
            candidates: [
              {
                id: "sk-a",
                title: "A",
                engine: "e",
                protagonistWant: "w",
                opposition: "o",
                method: "m",
                cost: "c",
                relationshipHeat: "r",
                endingDirection: "end",
              },
              {
                id: "sk-b",
                title: "B",
                engine: "e2",
                protagonistWant: "w2",
                opposition: "o2",
                method: "m2",
                cost: "c2",
                relationshipHeat: "r2",
                endingDirection: "end2",
              },
            ],
          },
          tokenUsage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
          repairUsed: false,
          repairAttempts: 0,
          diagnostics: {
            strategy: "json_object",
            profile: { provider: "test", model: "fake" },
            reasoningForcedOff: false,
            fallbackAvailable: false,
            fallbackUsed: false,
            errorCategory: null,
          },
        };
      }
      throw new Error(`unexpected prompt ${promptId}`);
    });

    try {
      const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;
      const started = await services.creativeWorkflowOrchestrator.startVerticalSlice({
        projectId,
        title: "上下文",
        idea: "上游制品必须进入 runner",
      });
      await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
      const task = await services.creativeRuntimeService.getTask(started.task.id);
      assert.equal(task.status, "waiting_confirmation");
      assert.equal(task.currentItemKey, "story.accept");
      assert.ok(seen.some((s) => String(s.promptId).includes("story.generate_candidates")));
      const storyCall = seen.find((s) => String(s.promptId).includes("story.generate_candidates"));
      assert.match(storyCall.messageText, /上游制品|ProjectIntent/);
    } finally {
      services.promptRunner.setPromptRunnerStructuredInvokerForTests();
      services.providerResolve.setCreativeGenerationProviderForTests(null);
      await services.prisma.$disconnect().catch(() => {});
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("phase2.2 R1 state delta candidate before accept; dual accept; local commit; fail-closed missing delta", async () => {
  const tempRoot = path.join(serverRoot, ".tmp");
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "cw-phase2-2-r1-"));
  try {
    const { databaseUrl } = setupTempSqliteDatabase(tempDir);
    const services = await loadCreativeModules(databaseUrl, "deterministic");
    services.providerResolve.setCreativeGenerationProviderForTests(null);

    const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;
    const started = await services.creativeWorkflowOrchestrator.startVerticalSlice({
      projectId,
      title: "R1 状态差",
      idea: "候选状态差不得直接写 dramaStateEntry",
    });

    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "story.accept",
      selectedCandidateId: "sk-a",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "characters.accept",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "series.accept",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);

    let task = await services.creativeRuntimeService.getTask(started.task.id);
    assert.equal(task.status, "waiting_confirmation", `unexpected status=${task.status} err=${task.lastError}`);
    assert.equal(task.currentItemKey, "episode.accept");

    const deltaVersions = await services.prisma.creativeArtifactVersion.findMany({
      where: { artifact: { projectId, artifactType: "StateDelta" } },
      include: { artifact: true },
    });
    assert.ok(deltaVersions.length >= 1, "extract_state_delta must create StateDelta");
    assert.ok(
      deltaVersions.every((v) => v.status === "ready_for_review" || v.status === "candidate"),
      "StateDelta must remain candidate before episode.accept",
    );
    assert.equal(
      await services.prisma.dramaStateEntry.count({ where: { projectId } }),
      0,
      "no dramaStateEntry before accept+commit",
    );

    // Dual accept: script + state delta (do this BEFORE any force-fail commit on same task)
    const accepted = await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started.task.id,
      stepKey: "episode.accept",
    });
    assert.ok(accepted.acceptedVersionId);
    assert.ok(accepted.stateDeltaVersionId);

    const scriptAccepted = await services.creativeArtifactService.getAcceptedVersion(
      projectId,
      services.creativeArtifactService.stableKeyFor("EpisodeScript", "1"),
    );
    const deltaAccepted = await services.creativeArtifactService.getAcceptedVersion(
      projectId,
      services.creativeArtifactService.stableKeyFor("StateDelta", "1"),
    );
    assert.ok(scriptAccepted);
    assert.ok(deltaAccepted);
    assert.ok(["accepted", "locked"].includes(scriptAccepted.status));
    assert.ok(["accepted", "locked"].includes(deltaAccepted.status));
    assert.equal(await services.prisma.dramaStateEntry.count({ where: { projectId } }), 0);

    let providerCalls = 0;
    const original = services.providerResolve.getCreativeGenerationProvider();
    services.providerResolve.setCreativeGenerationProviderForTests({
      kind: original.kind,
      generate: async (input) => {
        providerCalls += 1;
        return original.generate(input);
      },
    });

    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
    task = await services.creativeRuntimeService.getTask(started.task.id);
    assert.equal(task.status, "succeeded", `task failed: ${task.lastError}`);
    assert.equal(providerCalls, 0, "commit_state must not call generation provider");

    const stateRows = await services.prisma.dramaStateEntry.findMany({ where: { projectId } });
    assert.ok(stateRows.length >= 1);
    assert.ok(stateRows.every((r) => r.status === "accepted"));
    assert.ok(stateRows.every((r) => r.sourceArtifactVersionId === scriptAccepted.id));

    const stateDecision = await services.prisma.creativeWorkflowDecision.findFirst({
      where: { projectId, decisionType: "state_commit" },
    });
    assert.ok(stateDecision);
    const payload = JSON.parse(stateDecision.payloadJson || "{}");
    assert.equal(payload.mode, "local_materialize");

    // Separate project: force commit without accept must fail-closed
    const projectIdBlocked = `proj_${crypto.randomBytes(4).toString("hex")}`;
    const startedBlocked = await services.creativeWorkflowOrchestrator.startVerticalSlice({
      projectId: projectIdBlocked,
      title: "阻断 commit",
      idea: "未接受不得物化",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(startedBlocked.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: startedBlocked.task.id,
      stepKey: "story.accept",
      selectedCandidateId: "sk-a",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(startedBlocked.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: startedBlocked.task.id,
      stepKey: "characters.accept",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(startedBlocked.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: startedBlocked.task.id,
      stepKey: "series.accept",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(startedBlocked.task.id);
    const tBlocked = await services.creativeRuntimeService.getTask(startedBlocked.task.id);
    assert.equal(tBlocked.currentItemKey, "episode.accept");
    const blocked = await services.creativeWorkflowOrchestrator.executeGenerationStep({
      taskId: tBlocked.id,
      runId: tBlocked.runs[0].id,
      projectId: projectIdBlocked,
      stepKey: "episode.commit_state",
    });
    assert.equal(blocked.status, "failed");
    assert.match(String(blocked.error || ""), /not accepted|blocked/i);
    assert.equal(await services.prisma.dramaStateEntry.count({ where: { projectId: projectIdBlocked } }), 0);

    // Missing StateDelta: episode.accept fail-closed
    const projectId2 = `proj_${crypto.randomBytes(4).toString("hex")}`;
    const started2 = await services.creativeWorkflowOrchestrator.startVerticalSlice({
      projectId: projectId2,
      title: "缺 delta",
      idea: "无状态差不得 accept",
    });
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started2.task.id);
    await services.creativeWorkflowOrchestrator.confirmStep({
      taskId: started2.task.id,
      stepKey: "story.accept",
      selectedCandidateId: "sk-a",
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
    await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started2.task.id);
    const t2 = await services.creativeRuntimeService.getTask(started2.task.id);
    assert.equal(t2.currentItemKey, "episode.accept");

    const deltaArts = await services.prisma.creativeArtifact.findMany({
      where: { projectId: projectId2, artifactType: "StateDelta" },
      include: { versions: true },
    });
    const deltaVersionIds = deltaArts.flatMap((a) => a.versions.map((v) => v.id));
    if (deltaVersionIds.length) {
      await services.prisma.creativeDependency.deleteMany({
        where: {
          OR: [
            { fromVersionId: { in: deltaVersionIds } },
            { toVersionId: { in: deltaVersionIds } },
          ],
        },
      });
      await services.prisma.creativeWorkflowDecision.deleteMany({
        where: { artifactVersionId: { in: deltaVersionIds } },
      });
      await services.prisma.creativeArtifactVersion.deleteMany({
        where: { id: { in: deltaVersionIds } },
      });
    }
    await services.prisma.creativeArtifact.deleteMany({
      where: { projectId: projectId2, artifactType: "StateDelta" },
    });
    await assert.rejects(
      () => services.creativeWorkflowOrchestrator.confirmStep({
        taskId: started2.task.id,
        stepKey: "episode.accept",
      }),
      /StateDelta|extract_state_delta|fail-closed|blocked/i,
    );

    services.providerResolve.setCreativeGenerationProviderForTests(null);
    await services.prisma.$disconnect().catch(() => {});
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});


test("phase2.2 R2 atomic dual-accept: invalid/missing/superseded StateDelta leaves EpisodeScript unaccepted", async () => {
  const tempRoot = path.join(serverRoot, ".tmp");
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "cw-phase2-2-r2-"));
  try {
    const { databaseUrl } = setupTempSqliteDatabase(tempDir);
    const services = await loadCreativeModules(databaseUrl, "deterministic");
    services.providerResolve.setCreativeGenerationProviderForTests(null);

    async function advanceToEpisodeAccept(projectId, title) {
      const started = await services.creativeWorkflowOrchestrator.startVerticalSlice({
        projectId,
        title,
        idea: "原子双接受回归",
      });
      await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
      await services.creativeWorkflowOrchestrator.confirmStep({
        taskId: started.task.id,
        stepKey: "story.accept",
        selectedCandidateId: "sk-a",
      });
      await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
      await services.creativeWorkflowOrchestrator.confirmStep({
        taskId: started.task.id,
        stepKey: "characters.accept",
      });
      await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
      await services.creativeWorkflowOrchestrator.confirmStep({
        taskId: started.task.id,
        stepKey: "series.accept",
      });
      await services.creativeWorkflowOrchestrator.runUntilGateOrDone(started.task.id);
      const task = await services.creativeRuntimeService.getTask(started.task.id);
      assert.equal(task.currentItemKey, "episode.accept");
      return started.task.id;
    }

    async function scriptStatus(projectId) {
      const script = await services.prisma.creativeArtifactVersion.findFirst({
        where: { artifact: { projectId, artifactType: "EpisodeScript" } },
        orderBy: { version: "desc" },
      });
      return script;
    }

    async function acceptDecisionsFor(projectId, versionId) {
      return services.prisma.creativeWorkflowDecision.count({
        where: {
          projectId,
          artifactVersionId: versionId,
          decisionType: { in: ["accept", "lock"] },
        },
      });
    }

    // Case A: missing StateDelta
    {
      const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;
      const taskId = await advanceToEpisodeAccept(projectId, "缺 delta 原子");
      const scriptBefore = await scriptStatus(projectId);
      assert.ok(scriptBefore);
      assert.ok(["candidate", "ready_for_review"].includes(scriptBefore.status));

      const deltaArts = await services.prisma.creativeArtifact.findMany({
        where: { projectId, artifactType: "StateDelta" },
        include: { versions: true },
      });
      const deltaVersionIds = deltaArts.flatMap((a) => a.versions.map((v) => v.id));
      if (deltaVersionIds.length) {
        await services.prisma.creativeDependency.deleteMany({
          where: {
            OR: [
              { fromVersionId: { in: deltaVersionIds } },
              { toVersionId: { in: deltaVersionIds } },
            ],
          },
        });
        await services.prisma.creativeWorkflowDecision.deleteMany({
          where: { artifactVersionId: { in: deltaVersionIds } },
        });
        await services.prisma.creativeArtifactVersion.deleteMany({
          where: { id: { in: deltaVersionIds } },
        });
      }
      await services.prisma.creativeArtifact.deleteMany({
        where: { projectId, artifactType: "StateDelta" },
      });

      await assert.rejects(
        () => services.creativeWorkflowOrchestrator.confirmStep({
          taskId,
          stepKey: "episode.accept",
        }),
        /StateDelta|fail-closed|blocked/i,
      );

      const scriptAfter = await scriptStatus(projectId);
      assert.ok(["candidate", "ready_for_review"].includes(scriptAfter.status),
        `script must remain candidate after failed dual-accept, got ${scriptAfter.status}`);
      assert.equal(await acceptDecisionsFor(projectId, scriptBefore.id), 0,
        "no partial accept decision on script");
      const acceptedScript = await services.creativeArtifactService.getAcceptedVersion(
        projectId,
        services.creativeArtifactService.stableKeyFor("EpisodeScript", "1"),
      );
      assert.equal(acceptedScript, null);
    }

    // Case B: superseded StateDelta only (no reviewable bound delta)
    {
      const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;
      const taskId = await advanceToEpisodeAccept(projectId, "superseded delta");
      const scriptBefore = await scriptStatus(projectId);
      const deltas = await services.prisma.creativeArtifactVersion.findMany({
        where: { artifact: { projectId, artifactType: "StateDelta" } },
      });
      assert.ok(deltas.length >= 1);
      await services.prisma.creativeArtifactVersion.updateMany({
        where: { id: { in: deltas.map((d) => d.id) } },
        data: { status: "superseded" },
      });

      await assert.rejects(
        () => services.creativeWorkflowOrchestrator.confirmStep({
          taskId,
          stepKey: "episode.accept",
        }),
        /StateDelta|fail-closed|blocked|superseded|non-stale/i,
      );

      const scriptAfter = await scriptStatus(projectId);
      assert.ok(["candidate", "ready_for_review"].includes(scriptAfter.status));
      assert.equal(await acceptDecisionsFor(projectId, scriptBefore.id), 0);
      assert.equal(
        await services.creativeArtifactService.getAcceptedVersion(
          projectId,
          services.creativeArtifactService.stableKeyFor("EpisodeScript", "1"),
        ),
        null,
      );
    }

    // Case C: acceptVersionsAtomically rejects stale mid-batch without partial accept
    {
      const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;
      await advanceToEpisodeAccept(projectId, "atomic service");
      const script = await scriptStatus(projectId);
      const delta = await services.prisma.creativeArtifactVersion.findFirst({
        where: {
          artifact: { projectId, artifactType: "StateDelta" },
          status: { in: ["candidate", "ready_for_review"] },
        },
      });
      assert.ok(script && delta);
      // Force delta to stale after load path would pick it — call atomic API with stale id
      await services.prisma.creativeArtifactVersion.update({
        where: { id: delta.id },
        data: { status: "stale" },
      });
      await assert.rejects(
        () => services.creativeArtifactService.acceptVersionsAtomically({
          projectId,
          items: [
            { versionId: script.id, rationale: "script" },
            { versionId: delta.id, rationale: "stale-delta" },
          ],
        }),
        /stale|unusable status|fail-closed|blocked/i,
      );
      const scriptReload = await services.prisma.creativeArtifactVersion.findUnique({
        where: { id: script.id },
      });
      assert.ok(["candidate", "ready_for_review"].includes(scriptReload.status),
        `atomic failure must not accept script, got ${scriptReload.status}`);
      assert.equal(await acceptDecisionsFor(projectId, script.id), 0);
      assert.equal(await acceptDecisionsFor(projectId, delta.id), 0);
    }

    // Case D: happy path still dual-accepts atomically
    {
      const projectId = `proj_${crypto.randomBytes(4).toString("hex")}`;
      const taskId = await advanceToEpisodeAccept(projectId, "atomic happy");
      const accepted = await services.creativeWorkflowOrchestrator.confirmStep({
        taskId,
        stepKey: "episode.accept",
      });
      assert.ok(accepted.acceptedVersionId);
      assert.ok(accepted.stateDeltaVersionId);
      const script = await services.creativeArtifactService.getAcceptedVersion(
        projectId,
        services.creativeArtifactService.stableKeyFor("EpisodeScript", "1"),
      );
      const delta = await services.creativeArtifactService.getAcceptedVersion(
        projectId,
        services.creativeArtifactService.stableKeyFor("StateDelta", "1"),
      );
      assert.ok(script);
      assert.ok(delta);
      assert.ok(["accepted", "locked"].includes(script.status));
      assert.ok(["accepted", "locked"].includes(delta.status));
    }

    await services.prisma.$disconnect().catch(() => {});
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

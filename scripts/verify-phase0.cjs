#!/usr/bin/env node
/**
 * Phase 0 aggregate verification gate.
 * Runs required install/typecheck/build/test/smoke steps and fails closed.
 *
 * Hard rules (Codex gate):
 * - Never pipe step output through `tail`/`head` in a way that can mask exit codes.
 * - Each step has a wall-clock timeout; timeout is a hard failure (exit 124).
 * - spawnSync inherits stdio so the original child status is preserved.
 * - Full server fast suite (`pnpm --filter @ai-novel/server test:node`) is a
 *   DEFAULT hard step. Do not demote it to report-only.
 * - Hang-safety is enforced by run-tests.cjs (timeout + --test-force-exit + process.exit).
 * - Test DB is an owned temp SQLite file; never mutates developer server/dev.db.
 * - After owned DB bootstrap, any failure/timeout/signal must still run cleanup
 *   (helpers throw Phase0ExitError; top-level sets process.exitCode after finally).
 * - Cleanup failure on an otherwise-green run is non-zero; step failure remains
 *   the primary exit code if cleanup also fails.
 */

const { spawnSync } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const ensureSchemaScript = path.join(root, "scripts", "ensure-test-sqlite-schema.cjs");

/** @type {{ name: string, command: string, args: string[], timeoutMs: number, env?: Record<string, string>, expectFailClosed?: boolean, needsOwnedDb?: boolean }[]} */
const steps = [
  { name: "toolchain", command: "node", args: ["scripts/check-toolchain.cjs"], timeoutMs: 30_000 },
  { name: "deps", command: "node", args: ["scripts/check-deps.cjs"], timeoutMs: 30_000 },
  {
    name: "prisma-generate",
    command: "pnpm",
    args: ["--filter", "@ai-novel/server", "exec", "prisma", "generate", "--config", "prisma.config.ts"],
    timeoutMs: 3 * 60_000,
  },
  { name: "typecheck", command: "pnpm", args: ["typecheck"], timeoutMs: 10 * 60_000 },
  { name: "build", command: "pnpm", args: ["build"], timeoutMs: 10 * 60_000 },
  {
    // Fail-closed safety: refuse non-owned paths (developer dev.db).
    name: "db-isolation-fail-closed",
    command: "node",
    args: [ensureSchemaScript, "--check-path", path.join(root, "server", "dev.db")],
    timeoutMs: 15_000,
    // This step is expected to fail (exit 2). Handled specially in runStep.
    expectFailClosed: true,
  },
  {
    // Isolation + cleanup-on-failure semantics (fast; may spawn inject-mode children).
    name: "db-cleanup-semantics-tests",
    command: "node",
    args: [
      "--test",
      "--test-force-exit",
      "scripts/ensure-test-sqlite-schema.safety.test.cjs",
      "scripts/verify-phase0.cleanup-semantics.test.cjs",
    ],
    timeoutMs: 3 * 60_000,
  },
  {
    name: "server-feature-flag-tests",
    command: "pnpm",
    args: [
      "--filter",
      "@ai-novel/server",
      "exec",
      "node",
      "--test",
      "--test-force-exit",
      "--test-concurrency=1",
      "tests/featureFlags.test.js",
    ],
    timeoutMs: 2 * 60_000,
  },
  {
    name: "drama-baseline-tests",
    command: "pnpm",
    args: [
      "--filter",
      "@ai-novel/server",
      "exec",
      "node",
      "--test",
      "--test-force-exit",
      "--test-concurrency=1",
      "tests/dramaDecoupling.test.js",
      "tests/dramaForge.test.js",
      "tests/dramaPipelineContract.test.js",
    ],
    timeoutMs: 5 * 60_000,
  },
  {
    name: "client-feature-flag-tests",
    command: "pnpm",
    args: [
      "--filter",
      "@ai-novel/client",
      "exec",
      "node",
      "--experimental-strip-types",
      "--test",
      "--test-force-exit",
      "tests/featureFlags.test.js",
    ],
    timeoutMs: 2 * 60_000,
  },
  {
    // Codex gate: full server fast suite is mandatory and fail-closed.
    // DATABASE_URL is injected from the owned temp db created below.
    name: "server-fast-tests",
    command: "pnpm",
    args: ["--filter", "@ai-novel/server", "test:node"],
    timeoutMs: 12 * 60_000,
    needsOwnedDb: true,
  },
  {
    name: "smoke-server-blank-sqlite",
    command: "node",
    args: ["scripts/smoke/server-blank-sqlite.cjs"],
    timeoutMs: 2 * 60_000,
    needsOwnedDb: true,
  },
  { name: "smoke-drama-flag", command: "node", args: ["scripts/smoke/drama-flag-smoke.cjs"], timeoutMs: 2 * 60_000 },
  { name: "smoke-client-drama-route", command: "node", args: ["scripts/smoke/client-drama-route-smoke.cjs"], timeoutMs: 60_000 },
  { name: "smoke-desktop-build", command: "node", args: ["scripts/smoke/desktop-build-smoke.cjs"], timeoutMs: 5 * 60_000 },
  {
    name: "diff-check",
    command: "git",
    args: ["diff", "--check"],
    timeoutMs: 30_000,
  },
];

/**
 * @param {number} exitCode
 * @param {string} [message]
 * @returns {never}
 */
function throwExit(exitCode, message) {
  if (message) {
    console.error(message);
  }
  const err = new Error(message || `phase0 exit ${exitCode}`);
  err.exitCode = exitCode;
  err.isPhase0Exit = true;
  throw err;
}

function bootstrapOwnedDb() {
  console.log("\n=== [verify:phase0] bootstrap-owned-temp-db ===");
  const result = spawnSync(process.execPath, [ensureSchemaScript], {
    cwd: root,
    encoding: "utf8",
    env: {
      // Force clean create — do not inherit a developer DATABASE_URL that might
      // point at server/dev.db.
      ...process.env,
      DATABASE_URL: "",
    },
    timeout: 3 * 60_000,
  });
  if (result.error) {
    console.error("[verify:phase0] owned db bootstrap spawn error", result.error);
    throwExit(1, "[verify:phase0] owned db bootstrap spawn error");
  }
  process.stdout.write(result.stdout || "");
  process.stderr.write(result.stderr || "");
  if (result.status !== 0) {
    throwExit(
      result.status ?? 1,
      `[verify:phase0] owned db bootstrap failed exit=${result.status}`,
    );
  }
  const ownedMatch = (result.stdout || "").match(/PHASE0_OWNED_DB_PATH=(.+)/);
  const urlMatch = (result.stdout || "").match(/DATABASE_URL=(file:.+)/);
  if (!ownedMatch || !urlMatch) {
    throwExit(
      1,
      "[verify:phase0] owned db bootstrap did not emit PHASE0_OWNED_DB_PATH / DATABASE_URL",
    );
  }
  return {
    ownedDbPath: ownedMatch[1].trim(),
    databaseUrl: urlMatch[1].trim(),
  };
}

/**
 * @param {string | null} ownedDbPath
 * @param {{ injectFail?: boolean }} [opts]
 * @returns {{ ok: boolean, status: number }}
 */
function cleanupOwnedDb(ownedDbPath, opts = {}) {
  const injectFail = opts.injectFail === true;
  if (!ownedDbPath) {
    if (injectFail) {
      console.error("[verify:phase0] cleanup inject fail (no owned path)");
      return { ok: false, status: 1 };
    }
    return { ok: true, status: 0 };
  }
  console.log(`\n=== [verify:phase0] cleanup-owned-temp-db path=${ownedDbPath} ===`);
  const result = spawnSync(
    process.execPath,
    [ensureSchemaScript, "--cleanup", "--path", ownedDbPath],
    {
      cwd: root,
      stdio: "inherit",
      env: {
        ...process.env,
        PHASE0_OWNED_DB_PATH: ownedDbPath,
      },
      timeout: 30_000,
    },
  );
  let status = result.status == null ? 1 : result.status;
  let ok = !result.error && status === 0;
  if (result.error) {
    console.error("[verify:phase0] cleanup spawn error", result.error);
    ok = false;
    status = 1;
  } else if (!ok) {
    console.error(
      `[verify:phase0] cleanup failed exit=${status} (path was owned; investigate)`,
    );
  }
  // Deterministic inject: real cleanup still ran (no leftover) but gate must fail.
  if (injectFail) {
    console.error(
      "[verify:phase0] cleanup inject fail forced (real cleanup attempted; gate non-zero)",
    );
    ok = false;
    if (status === 0) status = 1;
  }
  return { ok, status };
}

function runStep(step, sharedEnv) {
  console.log(`\n=== [verify:phase0] ${step.name} (timeout=${step.timeoutMs}ms) ===`);
  const started = Date.now();
  const env = {
    ...process.env,
    ...sharedEnv,
    ...(step.env || {}),
  };
  // Nested inject children must not inherit parent inject flags.
  delete env.PHASE0_INJECT_STEP_FAIL;
  delete env.PHASE0_INJECT_CLEANUP_FAIL;
  const result = spawnSync(step.command, step.args, {
    cwd: root,
    stdio: "inherit",
    env,
    shell: process.platform === "win32",
    timeout: step.timeoutMs,
    killSignal: "SIGTERM",
  });
  const elapsed = Date.now() - started;

  if (step.expectFailClosed) {
    // Safety probe must exit non-zero (fail closed on developer dev.db).
    if (result.status && result.status !== 0) {
      console.log(
        `[verify:phase0] ${step.name} ok (fail-closed as expected) exit=${result.status} elapsed=${elapsed}ms`,
      );
      return;
    }
    throwExit(
      1,
      `\n[verify:phase0] FAILED at step: ${step.name} — expected fail-closed non-zero, got exit=${result.status}`,
    );
  }

  if (result.error) {
    if (result.error.code === "ETIMEDOUT") {
      throwExit(
        124,
        `\n[verify:phase0] TIMEOUT at step: ${step.name} after ${step.timeoutMs}ms (elapsed=${elapsed}ms)`,
      );
    }
    console.error(`\n[verify:phase0] SPAWN ERROR at step: ${step.name}`, result.error);
    throwExit(1, `[verify:phase0] SPAWN ERROR at step: ${step.name}`);
  }

  if (result.signal) {
    throwExit(
      1,
      `\n[verify:phase0] SIGNAL ${result.signal} at step: ${step.name} (elapsed=${elapsed}ms)`,
    );
  }

  if (result.status !== 0) {
    throwExit(
      result.status ?? 1,
      `\n[verify:phase0] FAILED at step: ${step.name} exit=${result.status} elapsed=${elapsed}ms`,
    );
  }

  console.log(`[verify:phase0] ${step.name} ok elapsed=${elapsed}ms`);
}

function main() {
  const injectStepFail = process.env.PHASE0_INJECT_STEP_FAIL === "1";
  const injectCleanupFail = process.env.PHASE0_INJECT_CLEANUP_FAIL === "1";

  console.log(
    "[verify:phase0] starting Phase 0 gate (fail-closed; includes full server-fast suite + owned temp DB)",
  );
  if (injectStepFail || injectCleanupFail) {
    console.log(
      `[verify:phase0] inject mode active stepFail=${injectStepFail} cleanupFail=${injectCleanupFail}`,
    );
  }

  let ownedDbPath = null;
  let sharedEnv = {};
  /** @type {number | null} null = success so far */
  let primaryExitCode = null;

  try {
    // Bootstrap owned temp DB before any step that needs DATABASE_URL.
    const boot = bootstrapOwnedDb();
    ownedDbPath = boot.ownedDbPath;
    sharedEnv = {
      DATABASE_URL: boot.databaseUrl,
      PHASE0_OWNED_DB_PATH: boot.ownedDbPath,
      AI_NOVEL_DATABASE_MODE: "sqlite",
    };
    console.log(`[verify:phase0] owned temp DB ready: ${ownedDbPath}`);
    // Machine-readable marker for fail-injection tests.
    console.log(`PHASE0_OWNED_DB_PATH=${ownedDbPath}`);

    if (injectStepFail) {
      throwExit(42, "[verify:phase0] injected step failure after owned DB create");
    }

    if (injectCleanupFail) {
      // Fast green path for cleanup-fail injection: skip heavy steps.
      console.log(
        "[verify:phase0] inject cleanup-fail mode: treating steps as passed; cleanup will force non-zero",
      );
    } else {
      for (const step of steps) {
        // Steps that need the owned DB inherit sharedEnv; others still get it
        // harmlessly (DATABASE_URL only affects prisma-backed paths).
        runStep(step, sharedEnv);
      }
      console.log("\n[verify:phase0] ALL STEPS PASSED");
    }
  } catch (err) {
    if (err && err.isPhase0Exit) {
      primaryExitCode = typeof err.exitCode === "number" ? err.exitCode : 1;
    } else {
      console.error("[verify:phase0] unexpected error", err);
      primaryExitCode = 1;
    }
  } finally {
    const cleanup = cleanupOwnedDb(ownedDbPath, { injectFail: injectCleanupFail });
    if (!cleanup.ok) {
      if (primaryExitCode == null) {
        // Green steps (or inject green path) but cleanup failed → must be non-zero.
        primaryExitCode = cleanup.status || 1;
        console.error(
          `[verify:phase0] cleanup failed on success path; forcing non-zero exit=${primaryExitCode}`,
        );
      } else {
        // Keep the original verification failure as the primary result.
        console.error(
          `[verify:phase0] cleanup also failed exit=${cleanup.status}; preserving primary exit=${primaryExitCode}`,
        );
      }
    }
  }

  process.exitCode = primaryExitCode == null ? 0 : primaryExitCode;
}

main();

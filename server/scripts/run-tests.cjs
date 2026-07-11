#!/usr/bin/env node
/**
 * Server test runner.
 *
 * Phase 0:
 * - Always launch via `node --test` in a child process.
 * - Force-exit after the suite reports (prevents hung pnpm wrappers).
 * - Default `--test-concurrency=1` preserves upstream serial-per-file semantics
 *   and avoids shared SQLite / global-state races under Node's multi-file runner.
 * - Wall-clock timeout + real exit code (124 on ETIMEDOUT).
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const serverRoot = path.resolve(__dirname, "..");
const testsRoot = path.join(serverRoot, "tests");

/** Default wall-clock budgets (ms). Override with PHASE0_TEST_TIMEOUT_MS / TEST_TIMEOUT_MS. */
const DEFAULT_TIMEOUTS_MS = {
  fast: 10 * 60 * 1000,
  integration: 15 * 60 * 1000,
  all: 25 * 60 * 1000,
};

const integrationTests = new Set([
  "directorTaskFactInspection.test.js",
  "directorWorkflowStepModules.test.js",
  "novelDirectorPipelineRuntime.test.js",
  "novelDirectorRetry.test.js",
  "novelWorkflowRuntime.test.js",
  "p0bRealPrismaChain.test.js",
  "prompting-governance.test.js",
  "prompting.test.js",
  "promptWorkbench.test.js",
  "ragCompatibilityBootstrap.test.js",
  "runtimeMigrations.test.js",
]);

function listTestFiles(directory) {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        return listTestFiles(fullPath);
      }
      return entry.isFile() && entry.name.endsWith(".test.js") ? [fullPath] : [];
    })
    .sort((left, right) => left.localeCompare(right));
}

function selectTestFiles(mode) {
  const allFiles = listTestFiles(testsRoot);
  if (mode === "integration") {
    return allFiles.filter((file) => integrationTests.has(path.basename(file)));
  }
  if (mode === "fast") {
    return allFiles.filter((file) => !integrationTests.has(path.basename(file)));
  }
  if (mode === "all") {
    return allFiles;
  }
  throw new Error(`Unknown test mode: ${mode}`);
}

function resolveTimeoutMs(mode) {
  const raw = process.env.PHASE0_TEST_TIMEOUT_MS ?? process.env.TEST_TIMEOUT_MS;
  if (raw && Number.isFinite(Number(raw)) && Number(raw) > 0) {
    return Number(raw);
  }
  return DEFAULT_TIMEOUTS_MS[mode] ?? DEFAULT_TIMEOUTS_MS.fast;
}

function resolveConcurrency() {
  // Default serial (1). Override with TEST_CONCURRENCY / PHASE0_TEST_CONCURRENCY if needed.
  const raw = process.env.PHASE0_TEST_CONCURRENCY ?? process.env.TEST_CONCURRENCY ?? "1";
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) {
    return 1;
  }
  return Math.floor(n);
}

const mode = process.argv[2] ?? "fast";
const files = selectTestFiles(mode);

if (files.length === 0) {
  console.error(`No tests selected for mode ${mode}.`);
  process.exit(1);
}

const timeoutMs = resolveTimeoutMs(mode);
const concurrency = resolveConcurrency();
const relativeFiles = files.map((file) => path.relative(serverRoot, file));

console.log(
  `[run-tests] mode=${mode} files=${relativeFiles.length} concurrency=${concurrency} timeoutMs=${timeoutMs} runner=node --test --test-force-exit`,
);

// Always use the node:test runner in a child process so:
// 1) TAP/summary is emitted
// 2) --test-force-exit tears down leftover handles from HTTP/server tests
// 3) this wrapper always process.exit with the real status (no require-and-return hang)
// 4) --test-concurrency=1 keeps file-serial semantics (shared SQLite safety)
const result = spawnSync(
  process.execPath,
  [
    "--test",
    "--test-force-exit",
    `--test-concurrency=${concurrency}`,
    ...relativeFiles,
  ],
  {
    cwd: serverRoot,
    stdio: "inherit",
    env: process.env,
    timeout: timeoutMs,
    killSignal: "SIGTERM",
  },
);

if (result.error) {
  if (result.error.code === "ETIMEDOUT") {
    console.error(
      `[run-tests] TIMEOUT after ${timeoutMs}ms (mode=${mode}). ` +
        `Increase PHASE0_TEST_TIMEOUT_MS if needed; suite did not finish cleanly.`,
    );
    process.exit(124);
  }
  console.error("[run-tests] failed to spawn test process:", result.error);
  process.exit(1);
}

if (result.signal) {
  console.error(`[run-tests] test process killed by signal ${result.signal}`);
  process.exit(1);
}

process.exit(result.status ?? 1);

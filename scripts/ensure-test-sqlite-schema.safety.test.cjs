#!/usr/bin/env node
/**
 * Safety tests for Phase 0 isolated SQLite bootstrap.
 * Proves:
 * 1) Existing non-test paths (server/dev.db) fail closed.
 * 2) Cleanup only acts on owned phase0 temp paths.
 * 3) Fresh owned temp db is created under os.tmpdir() and cleaned only there.
 * 4) Schema fail after touch self-deletes the owned empty DB (no leftover).
 * 5) Real unlink failure (directory at owned phase0-*.db path) makes --cleanup non-zero.
 */

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "scripts", "ensure-test-sqlite-schema.cjs");
const serverDevDb = path.join(root, "server", "dev.db");
const phase0TempRoot = path.join(os.tmpdir(), "ai-novel-phase0-test-db");

function run(args, env = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

function extractOwnedPath(stdout, stderr) {
  const text = `${stdout || ""}\n${stderr || ""}`;
  const match = text.match(/PHASE0_OWNED_DB_PATH=(.+)/);
  return match ? match[1].trim() : null;
}

describe("ensure-test-sqlite-schema isolation", () => {
  it("fail-closed rejects developer server/dev.db via --check-path", () => {
    const result = run(["--check-path", serverDevDb]);
    assert.notEqual(result.status, 0, "must exit non-zero for developer dev.db");
    assert.match(result.stderr || "", /FAIL-CLOSED|not allowed/i);
  });

  it("fail-closed rejects DATABASE_URL pointing at server/dev.db", () => {
    const result = run([], {
      DATABASE_URL: `file:${serverDevDb}`,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr || "", /FAIL-CLOSED|refusing|non-owned/i);
  });

  it("fail-closed rejects cleanup of non-owned paths", () => {
    const result = run(["--cleanup", "--path", serverDevDb]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr || "", /FAIL-CLOSED|refusing cleanup|non-owned/i);
    // Developer db must still exist if it existed before (we never delete it).
    // If it does not exist in a blank worktree, that is fine — we only assert we did not create damage.
  });

  it("creates an owned temp db under phase0 temp root and cleans only that path", () => {
    // Create
    const create = run([], { DATABASE_URL: "", PHASE0_INJECT_SCHEMA_FAIL: "" });
    assert.equal(create.status, 0, `create failed: ${create.stderr}\n${create.stdout}`);
    const ownedMatch = (create.stdout || "").match(/PHASE0_OWNED_DB_PATH=(.+)/);
    assert.ok(ownedMatch, "must emit PHASE0_OWNED_DB_PATH");
    const ownedPath = ownedMatch[1].trim();
    assert.ok(fs.existsSync(ownedPath), "owned db file must exist after create");
    assert.ok(
      ownedPath.includes(`${path.sep}ai-novel-phase0-test-db${path.sep}`) ||
        ownedPath.includes("/ai-novel-phase0-test-db/"),
      `owned path must be under phase0 temp root, got ${ownedPath}`,
    );
    assert.match(path.basename(ownedPath), /^phase0-.+\.db$/);

    // Cleanup owned
    const cleanup = run(["--cleanup", "--path", ownedPath]);
    assert.equal(cleanup.status, 0, `cleanup failed: ${cleanup.stderr}`);
    assert.equal(fs.existsSync(ownedPath), false, "owned db must be removed");
  });

  it("schema fail after touch: non-zero and owned path does not remain", () => {
    const result = run([], {
      DATABASE_URL: "",
      PHASE0_INJECT_SCHEMA_FAIL: "1",
    });
    assert.notEqual(result.status, 0, `must exit non-zero on inject schema fail\n${result.stderr}\n${result.stdout}`);
    const ownedPath = extractOwnedPath(result.stdout, result.stderr);
    assert.ok(ownedPath, `must emit PHASE0_OWNED_DB_PATH for cleanup assertion\n${result.stdout}\n${result.stderr}`);
    assert.ok(
      ownedPath.includes(`${path.sep}ai-novel-phase0-test-db${path.sep}`) ||
        ownedPath.includes("/ai-novel-phase0-test-db/"),
      `owned path must be under phase0 temp root, got ${ownedPath}`,
    );
    assert.equal(
      fs.existsSync(ownedPath),
      false,
      `owned empty db must be self-deleted after schema fail: ${ownedPath}`,
    );
    for (const suffix of ["-journal", "-wal", "-shm"]) {
      assert.equal(
        fs.existsSync(`${ownedPath}${suffix}`),
        false,
        `owned artifact must be gone: ${ownedPath}${suffix}`,
      );
    }
    assert.match(
      `${result.stderr || ""}\n${result.stdout || ""}`,
      /injected schema failure|bootstrap failed after create|removed owned path/i,
    );
  });

  it("real cleanup unlink failure: directory at owned phase0 path exits non-zero", () => {
    // Stable, permission-free failure: create a directory named like an owned
    // phase0-*.db file so unlinkSync fails (EISDIR / operation not permitted on dir).
    fs.mkdirSync(phase0TempRoot, { recursive: true });
    const ownedPath = path.join(
      phase0TempRoot,
      `phase0-cleanup-fail-${Date.now()}-${crypto.randomBytes(3).toString("hex")}.db`,
    );
    fs.mkdirSync(ownedPath, { recursive: true });
    // Put a nested file so accidental rmdir-less cleanup cannot silently succeed.
    fs.writeFileSync(path.join(ownedPath, "nested.txt"), "block-unlink");

    try {
      const cleanup = run(["--cleanup", "--path", ownedPath]);
      assert.notEqual(
        cleanup.status,
        0,
        `cleanup must hard-fail when unlink cannot delete directory path\n${cleanup.stderr}\n${cleanup.stdout}`,
      );
      assert.match(
        `${cleanup.stderr || ""}\n${cleanup.stdout || ""}`,
        /failed to clean|cleanup failed/i,
      );
      // Directory still present (cleanup could not remove it via unlink).
      assert.ok(fs.existsSync(ownedPath), "directory fixture must still exist after failed unlink");
    } finally {
      // Test owns the fixture: remove nested file then directory.
      try {
        fs.rmSync(ownedPath, { recursive: true, force: true });
      } catch {
        // best effort
      }
      assert.equal(fs.existsSync(ownedPath), false, "test finally must remove directory fixture");
    }
  });
});

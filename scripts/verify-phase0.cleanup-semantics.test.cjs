#!/usr/bin/env node
/**
 * Fail-injection tests for verify-phase0 cleanup / exit semantics.
 *
 * Fast and deterministic: children run in PHASE0_INJECT_* modes and never
 * execute the full Phase 0 gate (typecheck/build/full suite).
 *
 * Proves:
 * 1) After owned DB create, an injected step failure exits non-zero and deletes the DB.
 * 2) Injected cleanup failure on an otherwise-green path exits non-zero.
 * 3) Step failure + cleanup failure preserves the primary step exit code.
 */

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const verifyScript = path.join(root, "scripts", "verify-phase0.cjs");

function runInject(envExtra) {
  return spawnSync(process.execPath, [verifyScript], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      // Do not inherit a developer DATABASE_URL into bootstrap.
      DATABASE_URL: "",
      PHASE0_OWNED_DB_PATH: "",
      PHASE0_INJECT_STEP_FAIL: "",
      PHASE0_INJECT_CLEANUP_FAIL: "",
      ...envExtra,
    },
    // Bootstrap + cleanup only; generous but still far below full gate.
    timeout: 3 * 60_000,
  });
}

function extractOwnedPath(stdout) {
  const marker = (stdout || "").match(/PHASE0_OWNED_DB_PATH=(.+)/);
  if (marker) return marker[1].trim();
  const ready = (stdout || "").match(/owned temp DB ready:\s*(.+)/);
  return ready ? ready[1].trim() : null;
}

describe("verify-phase0 cleanup semantics", () => {
  it("step fail after owned DB: non-zero exit and owned DB deleted", () => {
    const result = runInject({ PHASE0_INJECT_STEP_FAIL: "1" });
    const ownedPath = extractOwnedPath(result.stdout || "");

    assert.equal(result.status, 42, `expected injected exit 42, got ${result.status}\n${result.stderr}\n${result.stdout}`);
    assert.ok(ownedPath, `must emit owned db path\n${result.stdout}`);
    assert.equal(
      fs.existsSync(ownedPath),
      false,
      `owned db must be cleaned after step fail: ${ownedPath}`,
    );
    assert.match(result.stderr || result.stdout || "", /injected step failure/i);
  });

  it("cleanup fail on green inject path: non-zero exit", () => {
    const result = runInject({ PHASE0_INJECT_CLEANUP_FAIL: "1" });
    const ownedPath = extractOwnedPath(result.stdout || "");

    assert.notEqual(result.status, 0, `cleanup-fail path must be non-zero\n${result.stderr}\n${result.stdout}`);
    assert.ok(ownedPath, `must emit owned db path\n${result.stdout}`);
    // Real cleanup still runs before inject fail, so no leftover.
    assert.equal(
      fs.existsSync(ownedPath),
      false,
      `owned db must still be removed when inject forces cleanup fail status: ${ownedPath}`,
    );
    assert.match(
      `${result.stderr || ""}\n${result.stdout || ""}`,
      /cleanup inject fail|cleanup failed on success path/i,
    );
  });

  it("step fail + cleanup fail: preserves primary step exit code", () => {
    const result = runInject({
      PHASE0_INJECT_STEP_FAIL: "1",
      PHASE0_INJECT_CLEANUP_FAIL: "1",
    });
    const ownedPath = extractOwnedPath(result.stdout || "");

    assert.equal(
      result.status,
      42,
      `primary step code 42 must win over cleanup fail, got ${result.status}\n${result.stderr}\n${result.stdout}`,
    );
    assert.ok(ownedPath, `must emit owned db path\n${result.stdout}`);
    assert.equal(fs.existsSync(ownedPath), false, `owned db must be cleaned: ${ownedPath}`);
    assert.match(
      `${result.stderr || ""}\n${result.stdout || ""}`,
      /preserving primary exit=42/i,
    );
  });
});

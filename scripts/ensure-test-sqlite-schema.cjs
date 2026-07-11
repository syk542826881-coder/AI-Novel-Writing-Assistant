#!/usr/bin/env node
/**
 * Phase 0 isolated SQLite bootstrap for the aggregate gate.
 *
 * Hard rules:
 * - Never touch the developer's `server/dev.db` (or any non-owned path).
 * - Create an owned temporary SQLite file under os.tmpdir(), apply Prisma schema,
 *   print/export DATABASE_URL for downstream test steps.
 * - Fail closed if DATABASE_URL points at a non-test / non-owned path.
 * - Cleanup only applies to the path this process created (see --cleanup / env).
 * - After the owned file is created (touch) and before success markers are printed,
 *   any failure must self-delete that owned DB (+ journal/wal/shm), then exit
 *   with the real non-zero code so parents never inherit leftover empty files.
 *
 * Modes:
 *   (default)           create owned temp db, push schema, print path + url
 *   --print-env         also write a shell-export snippet to --env-file
 *   --cleanup           delete PHASE0_OWNED_DB_PATH if it is under the phase0 temp root
 *   --check-path <p>    fail-closed safety probe (exit 2 if path is not allowed)
 *
 * Inject (tests only):
 *   PHASE0_INJECT_SCHEMA_FAIL=1  fail after touch, before success markers
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "..");
const serverRoot = path.join(root, "server");
const PHASE0_TEMP_ROOT = path.join(os.tmpdir(), "ai-novel-phase0-test-db");
const DEV_DB_CANDIDATES = [
  path.resolve(serverRoot, "dev.db"),
  path.resolve(root, "server/dev.db"),
  path.resolve(serverRoot, "prisma/dev.db"),
];

function isUnder(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function isOwnedPhase0Path(dbPath) {
  const resolved = path.resolve(dbPath);
  if (DEV_DB_CANDIDATES.some((p) => path.resolve(p) === resolved)) {
    return false;
  }
  // Must live under the phase0 temp root and look like our owned file.
  if (!isUnder(PHASE0_TEMP_ROOT, resolved)) {
    return false;
  }
  const base = path.basename(resolved);
  return base.startsWith("phase0-") && base.endsWith(".db");
}

function failClosed(message, code = 2) {
  console.error(`[ensure-test-sqlite-schema] FAIL-CLOSED: ${message}`);
  process.exit(code);
}

/**
 * Delete owned phase0 DB artifacts only. Never acts on non-owned paths.
 * @param {string | null | undefined} dbPath
 * @returns {{ attempted: boolean, ok: boolean, errors: string[] }}
 *   attempted=false when path missing/non-owned (no work).
 *   ok=false when any unlink of an existing owned artifact fails.
 */
function removeOwnedArtifacts(dbPath) {
  if (!dbPath) {
    return { attempted: false, ok: true, errors: [] };
  }
  const resolved = path.resolve(dbPath);
  if (!isOwnedPhase0Path(resolved)) {
    return { attempted: false, ok: true, errors: [] };
  }
  /** @type {string[]} */
  const errors = [];
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const p = `${resolved}${suffix}`;
    if (!fs.existsSync(p)) continue;
    try {
      fs.unlinkSync(p);
      console.log(`[ensure-test-sqlite-schema] cleaned ${p}`);
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      console.error(`[ensure-test-sqlite-schema] failed to clean ${p}: ${msg}`);
      errors.push(`${p}: ${msg}`);
    }
  }
  return { attempted: true, ok: errors.length === 0, errors };
}

/**
 * After a create-path failure: clean owned artifacts (if any), emit path marker
 * for tests, then exit with the original non-zero code.
 * @param {string | null | undefined} dbPath
 * @param {number} code
 * @param {string} message
 * @returns {never}
 */
function failAfterCreate(dbPath, code, message) {
  const exitCode = typeof code === "number" && code !== 0 ? code : 1;
  console.error(`[ensure-test-sqlite-schema] ${message}`);
  if (dbPath) {
    // Emit path so callers/tests can assert cleanup even when markers never succeed.
    console.error(`[ensure-test-sqlite-schema] PHASE0_OWNED_DB_PATH=${path.resolve(dbPath)}`);
    console.log(`[ensure-test-sqlite-schema] PHASE0_OWNED_DB_PATH=${path.resolve(dbPath)}`);
    if (isOwnedPhase0Path(dbPath)) {
      const cleanup = removeOwnedArtifacts(dbPath);
      if (cleanup.ok) {
        console.error(
          `[ensure-test-sqlite-schema] bootstrap failed after create; removed owned path=${path.resolve(dbPath)}`,
        );
      } else {
        // Keep the original bootstrap failure as the primary exit code.
        console.error(
          `[ensure-test-sqlite-schema] bootstrap failed after create; cleanup also failed for owned path=${path.resolve(dbPath)} errors=${cleanup.errors.join("; ")}`,
        );
      }
    } else {
      console.error(
        `[ensure-test-sqlite-schema] bootstrap failed; refusing cleanup of non-owned path=${path.resolve(dbPath)}`,
      );
    }
  }
  process.exit(exitCode);
}

function hasCoreTables(dbPath) {
  if (!fs.existsSync(dbPath) || fs.statSync(dbPath).size < 8192) {
    return false;
  }
  const probe = `
const Database = require("better-sqlite3");
const db = new Database(${JSON.stringify(dbPath)}, { readonly: true, fileMustExist: true });
const required = ["Novel", "AppSetting", "CreativeHubThread", "DirectorRun"];
try {
  for (const table of required) {
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ? LIMIT 1").get(table);
    if (!row) process.exit(3);
  }
  process.exit(0);
} finally {
  db.close();
}
`;
  const result = spawnSync(process.execPath, ["-e", probe], {
    cwd: serverRoot,
    env: process.env,
    encoding: "utf8",
  });
  return result.status === 0;
}

/**
 * Apply prisma schema to an owned path. Does not process.exit.
 * @returns {{ ok: boolean, status: number, message?: string }}
 */
function pushSchema(dbPath) {
  const databaseUrl = `file:${dbPath}`;
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    AI_NOVEL_DATABASE_MODE: "sqlite",
    RUST_LOG: process.env.RUST_LOG || "info",
  };

  console.log(`[ensure-test-sqlite-schema] applying prisma schema to owned path=${dbPath}`);
  const result = spawnSync(
    "pnpm",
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
      cwd: root,
      env,
      stdio: "inherit",
      shell: process.platform === "win32",
    },
  );

  if (result.error) {
    console.error("[ensure-test-sqlite-schema] spawn error", result.error);
    return { ok: false, status: 1, message: "spawn error during prisma db push" };
  }
  if (result.status !== 0) {
    return {
      ok: false,
      status: result.status ?? 1,
      message: `prisma db push failed exit=${result.status}`,
    };
  }
  if (!hasCoreTables(dbPath)) {
    return {
      ok: false,
      status: 1,
      message: "push reported success but core tables missing",
    };
  }
  return { ok: true, status: 0 };
}

function createOwnedDb() {
  fs.mkdirSync(PHASE0_TEMP_ROOT, { recursive: true });
  const id = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const dbPath = path.join(PHASE0_TEMP_ROOT, `phase0-${id}.db`);
  // Touch empty file so path exists; prisma push will populate.
  fs.writeFileSync(dbPath, "");

  // From this point until success markers, any failure must self-clean.
  if (!isOwnedPhase0Path(dbPath)) {
    failAfterCreate(dbPath, 2, `created path is not recognized as owned: ${dbPath}`);
  }

  // Fast deterministic inject for tests: fail after touch, before schema success.
  if (process.env.PHASE0_INJECT_SCHEMA_FAIL === "1") {
    failAfterCreate(
      dbPath,
      1,
      "injected schema failure after owned file create (PHASE0_INJECT_SCHEMA_FAIL=1)",
    );
  }

  const pushed = pushSchema(dbPath);
  if (!pushed.ok) {
    failAfterCreate(dbPath, pushed.status, pushed.message || "schema push failed");
  }
  return dbPath;
}

/**
 * @param {string | null | undefined} dbPath
 * @returns {{ ok: boolean, status: number }}
 */
function cleanupOwned(dbPath) {
  if (!dbPath) {
    console.log("[ensure-test-sqlite-schema] cleanup: no path provided, nothing to do");
    return { ok: true, status: 0 };
  }
  const resolved = path.resolve(dbPath);
  if (!isOwnedPhase0Path(resolved)) {
    failClosed(
      `refusing cleanup of non-owned path: ${resolved} (only ${PHASE0_TEMP_ROOT}/phase0-*.db)`,
    );
  }
  const result = removeOwnedArtifacts(resolved);
  if (!result.ok) {
    console.error(
      `[ensure-test-sqlite-schema] cleanup failed for owned path=${resolved} errors=${result.errors.join("; ")}`,
    );
    return { ok: false, status: 1 };
  }
  return { ok: true, status: 0 };
}

// --- CLI ---
const args = process.argv.slice(2);

if (args.includes("--check-path")) {
  const idx = args.indexOf("--check-path");
  const target = args[idx + 1];
  if (!target) {
    failClosed("--check-path requires a path argument");
  }
  if (!isOwnedPhase0Path(target)) {
    failClosed(`path not allowed for phase0 test db: ${path.resolve(target)}`);
  }
  console.log(`[ensure-test-sqlite-schema] check-path ok ${path.resolve(target)}`);
  process.exit(0);
}

if (args.includes("--cleanup")) {
  const fromEnv = process.env.PHASE0_OWNED_DB_PATH;
  const idx = args.indexOf("--path");
  const fromArg = idx >= 0 ? args[idx + 1] : undefined;
  const cleanup = cleanupOwned(fromArg || fromEnv);
  process.exit(cleanup.ok ? 0 : cleanup.status || 1);
}

// If caller already set DATABASE_URL, only accept owned phase0 paths.
if (process.env.DATABASE_URL) {
  const raw = process.env.DATABASE_URL.trim();
  if (!raw.startsWith("file:")) {
    failClosed(`only sqlite file: URLs are supported, got: ${raw}`);
  }
  const filePart = raw.slice("file:".length);
  const dbPath = path.isAbsolute(filePart) ? filePart : path.resolve(serverRoot, filePart);
  if (!isOwnedPhase0Path(dbPath)) {
    failClosed(
      `refusing to bootstrap non-owned DATABASE_URL path: ${dbPath}. ` +
        `Phase 0 must use an owned temp file under ${PHASE0_TEMP_ROOT}, never server/dev.db.`,
    );
  }
  // Re-bootstrap of an already-owned path: on push failure clean only if we
  // are not leaving a developer path (always owned here). Prefer keep partial
  // existing DB only when tables already present; push failure self-cleans so
  // parents never inherit a half-created empty file from this process.
  if (!hasCoreTables(dbPath)) {
    if (process.env.PHASE0_INJECT_SCHEMA_FAIL === "1") {
      failAfterCreate(
        dbPath,
        1,
        "injected schema failure for existing owned DATABASE_URL (PHASE0_INJECT_SCHEMA_FAIL=1)",
      );
    }
    const pushed = pushSchema(dbPath);
    if (!pushed.ok) {
      failAfterCreate(dbPath, pushed.status, pushed.message || "schema push failed");
    }
  } else {
    console.log(`[ensure-test-sqlite-schema] ok existing owned schema path=${dbPath}`);
  }
  console.log(`[ensure-test-sqlite-schema] DATABASE_URL=file:${dbPath}`);
  console.log(`[ensure-test-sqlite-schema] PHASE0_OWNED_DB_PATH=${dbPath}`);
  process.exit(0);
}

// Default: create a fresh owned temp db.
const dbPath = createOwnedDb();
const databaseUrl = `file:${dbPath}`;
console.log(`[ensure-test-sqlite-schema] ok path=${dbPath}`);
console.log(`[ensure-test-sqlite-schema] DATABASE_URL=${databaseUrl}`);
console.log(`[ensure-test-sqlite-schema] PHASE0_OWNED_DB_PATH=${dbPath}`);

const envFileIdx = args.indexOf("--env-file");
if (envFileIdx >= 0) {
  const envFile = args[envFileIdx + 1];
  if (!envFile) {
    // Success markers already printed; rare path — still fail closed without
    // deleting a fully bootstrapped DB (caller owns it via printed path).
    failClosed("--env-file requires a path");
  }
  fs.writeFileSync(
    envFile,
    `export DATABASE_URL=${JSON.stringify(databaseUrl)}\n` +
      `export PHASE0_OWNED_DB_PATH=${JSON.stringify(dbPath)}\n` +
      `export AI_NOVEL_DATABASE_MODE=sqlite\n`,
  );
  console.log(`[ensure-test-sqlite-schema] wrote env file ${envFile}`);
}

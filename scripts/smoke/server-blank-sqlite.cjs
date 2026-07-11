#!/usr/bin/env node
/**
 * Blank-environment server smoke:
 * - temporary SQLite file (does not touch developer dev.db)
 * - runs runtime DB readiness
 * - starts createApp HTTP server on ephemeral port
 * - hits /api/health
 * - exits cleanly without hanging workers
 */

const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const serverRoot = path.join(root, "server");
const distApp = path.join(serverRoot, "dist", "app.js");

function fail(message) {
  console.error(`[smoke:server-blank-sqlite] ${message}`);
  process.exit(1);
}

if (!fs.existsSync(distApp)) {
  fail(`server dist missing: ${distApp}. Run pnpm --filter @ai-novel/server build first.`);
}

function listen(app) {
  const server = http.createServer(app);
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("failed to bind ephemeral port"));
        return;
      }
      resolve({ server, port: address.port });
    });
    server.once("error", reject);
  });
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "short-drama-phase0-"));
  const dbPath = path.join(tmpDir, "phase0-smoke.db");

  process.chdir(serverRoot);
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.AI_NOVEL_DATABASE_MODE = "sqlite";
  process.env.RAG_ENABLED = "false";
  process.env.HOST = "127.0.0.1";
  process.env.ALLOW_LAN = "false";
  delete process.env.DRAMA_V1_ENABLED;

  // Isolate Prisma client module state to this DATABASE_URL.
  const prismaPath = path.join(serverRoot, "dist", "db", "prisma.js");
  delete require.cache[require.resolve(prismaPath)];

  const { ensureRuntimeDatabaseReady } = require(path.join(serverRoot, "dist", "db", "runtimeMigrations.js"));
  await ensureRuntimeDatabaseReady();

  const { createApp } = require(distApp);
  const app = createApp();
  const { server, port } = await listen(app);

  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    const body = await response.json();
    if (response.status !== 200 || body?.success !== true) {
      fail(`health check failed: status=${response.status} body=${JSON.stringify(body)}`);
    }
    console.log(`[smoke:server-blank-sqlite] ok port=${port} db=${dbPath}`);
  } finally {
    await closeServer(server);
    try {
      const { prisma } = require(prismaPath);
      if (prisma?.$disconnect) {
        await prisma.$disconnect();
      }
    } catch {
      // ignore disconnect errors
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // best-effort cleanup
    }
  }
}

main().catch((error) => {
  console.error("[smoke:server-blank-sqlite] failed", error);
  process.exit(1);
});

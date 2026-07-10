#!/usr/bin/env node
/**
 * Drama feature-flag smoke for /api/drama:
 * - default OFF => 404 with explicit message
 * - DRAMA_V1_ENABLED=true => production tracks endpoint reachable (200)
 *
 * Uses temporary SQLite. Does not call LLM providers.
 * Uses createApp + ephemeral listen (not startServer) to avoid background workers.
 */

const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const serverRoot = path.join(root, "server");
const distApp = path.join(serverRoot, "dist", "app.js");
const distFlags = path.join(serverRoot, "dist", "config", "featureFlags.js");

function fail(message) {
  console.error(`[smoke:drama-flag] ${message}`);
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

function reloadModule(modulePath) {
  delete require.cache[require.resolve(modulePath)];
  return require(modulePath);
}

async function withApp(envPatch, fn) {
  const previous = {};
  for (const [key, value] of Object.entries(envPatch)) {
    previous[key] = process.env[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  try {
    reloadModule(distFlags);
    const { createApp } = reloadModule(distApp);
    const app = createApp();
    const { server, port } = await listen(app);
    try {
      await fn(port);
    } finally {
      await closeServer(server);
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "short-drama-flag-"));
  const dbPath = path.join(tmpDir, "flag-smoke.db");

  process.chdir(serverRoot);
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.AI_NOVEL_DATABASE_MODE = "sqlite";
  process.env.RAG_ENABLED = "false";
  process.env.HOST = "127.0.0.1";
  process.env.ALLOW_LAN = "false";

  const prismaPath = path.join(serverRoot, "dist", "db", "prisma.js");
  delete require.cache[require.resolve(prismaPath)];

  const { ensureRuntimeDatabaseReady } = require(path.join(serverRoot, "dist", "db", "runtimeMigrations.js"));
  await ensureRuntimeDatabaseReady();

  await withApp({ DRAMA_V1_ENABLED: undefined }, async (port) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/drama/projects`);
    const body = await response.json();
    if (response.status !== 404 || body?.success !== false) {
      fail(`expected drama disabled 404, got status=${response.status} body=${JSON.stringify(body)}`);
    }
    if (!String(body?.error ?? "").includes("未启用")) {
      fail(`expected disabled message, got ${JSON.stringify(body)}`);
    }
    console.log("[smoke:drama-flag] OFF => 404 ok");
  });

  await withApp({ DRAMA_V1_ENABLED: "true" }, async (port) => {
    // tracks is static catalog and does not require DB rows
    const response = await fetch(`http://127.0.0.1:${port}/api/drama/tracks`);
    const body = await response.json();
    if (response.status !== 200 || body?.success !== true) {
      fail(`expected drama enabled 200, got status=${response.status} body=${JSON.stringify(body)}`);
    }
    if (!Array.isArray(body.data)) {
      fail(`expected tracks array, got ${JSON.stringify(body)}`);
    }
    console.log("[smoke:drama-flag] ON => /api/drama/tracks ok");
  });

  try {
    const { prisma } = require(prismaPath);
    if (prisma?.$disconnect) {
      await prisma.$disconnect();
    }
  } catch {
    // ignore
  }

  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore
  }

  console.log("[smoke:drama-flag] ok");
}

main().catch((error) => {
  console.error("[smoke:drama-flag] failed", error);
  process.exit(1);
});

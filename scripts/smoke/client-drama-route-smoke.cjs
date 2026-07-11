#!/usr/bin/env node
/**
 * Client /drama route smoke based on build artifacts + source contracts.
 * Does not require a browser. Verifies:
 * 1) featureFlags source defaults dramaV1Enabled to OFF (truthy-only env)
 * 2) router gates drama paths on featureFlags.dramaV1Enabled
 * 3) client production build emits index.html (route shell reachable after enable)
 */

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");

function fail(message) {
  console.error(`[smoke:client-drama-route] ${message}`);
  process.exit(1);
}

function assertIncludes(filePath, needle, label) {
  const text = fs.readFileSync(filePath, "utf8");
  if (!text.includes(needle)) {
    fail(`${label}: missing ${JSON.stringify(needle)} in ${path.relative(root, filePath)}`);
  }
}

const featureFlagsPath = path.join(root, "client/src/config/featureFlags.ts");
const routerPath = path.join(root, "client/src/router/index.tsx");
const sidebarPath = path.join(root, "client/src/components/layout/Sidebar.tsx");
const distIndex = path.join(root, "client/dist/index.html");

assertIncludes(featureFlagsPath, "VITE_DRAMA_V1_ENABLED", "featureFlags");
assertIncludes(featureFlagsPath, "dramaV1Enabled", "featureFlags");
assertIncludes(featureFlagsPath, "isTruthyFlag", "featureFlags default-off helper");
assertIncludes(routerPath, "featureFlags.dramaV1Enabled", "router gate");
assertIncludes(routerPath, 'path: "drama"', "router drama path");
assertIncludes(sidebarPath, "featureFlags.dramaV1Enabled", "sidebar gate");

if (!fs.existsSync(distIndex)) {
  fail(`client dist missing: ${distIndex}. Run pnpm --filter @ai-novel/client build first.`);
}

const indexHtml = fs.readFileSync(distIndex, "utf8");
if (!indexHtml.includes("<div id=\"root\"") && !indexHtml.includes("id=\"root\"")) {
  fail("client dist index.html missing root mount");
}

// When flag is off at build time, SPA still ships; runtime env is baked by Vite.
// Document that enabling requires rebuild with VITE_DRAMA_V1_ENABLED=true.
console.log("[smoke:client-drama-route] source contracts ok");
console.log("[smoke:client-drama-route] client dist index.html present");
console.log(
  "[smoke:client-drama-route] note: Vite bakes VITE_* at build time; enable with VITE_DRAMA_V1_ENABLED=true before build/dev",
);
console.log("[smoke:client-drama-route] ok");

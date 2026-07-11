#!/usr/bin/env node
/**
 * Desktop automated smoke (non-GUI):
 * - package entry fields
 * - typecheck/build artifacts for main process
 * Does NOT claim Electron GUI launch was verified.
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "../..");
const desktopRoot = path.join(root, "desktop");

function fail(message) {
  console.error(`[smoke:desktop-build] ${message}`);
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(desktopRoot, "package.json"), "utf8"));
if (!pkg.main) {
  fail("desktop package.json missing main");
}
if (!pkg.scripts?.build || !pkg.scripts?.typecheck) {
  fail("desktop package.json missing build/typecheck scripts");
}

const mainTs = path.join(desktopRoot, "src/main.ts");
const preloadTs = path.join(desktopRoot, "src/preload.ts");
if (!fs.existsSync(mainTs) || !fs.existsSync(preloadTs)) {
  fail("desktop main/preload sources missing");
}

const typecheck = spawnSync("pnpm", ["--filter", "@ai-novel/desktop", "typecheck"], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});
if (typecheck.status !== 0) {
  fail("desktop typecheck failed");
}

const build = spawnSync("pnpm", ["--filter", "@ai-novel/desktop", "build"], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});
if (build.status !== 0) {
  fail("desktop build failed");
}

const mainJs = path.join(desktopRoot, "dist/main.js");
if (!fs.existsSync(mainJs)) {
  fail(`expected desktop build output missing: ${mainJs}`);
}

console.log("[smoke:desktop-build] typecheck+build ok");
console.log("[smoke:desktop-build] GUI launch: NOT verified in this smoke (known limitation if no display/runtime)");
console.log("[smoke:desktop-build] ok");

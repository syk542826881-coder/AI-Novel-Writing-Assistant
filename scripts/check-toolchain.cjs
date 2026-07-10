#!/usr/bin/env node
/**
 * Phase 0 toolchain contract: Node 24 + pnpm via Corepack.
 * Fails closed so fresh clones do not silently drift to npm/yarn or Node 20/22.
 */

const REQUIRED_MAJOR = 24;
const REQUIRED_PNPM = "10.6.0";

function fail(message) {
  console.error(`[check-toolchain] ${message}`);
  process.exit(1);
}

const nodeMajor = Number(process.versions.node.split(".")[0]);
if (!Number.isFinite(nodeMajor) || nodeMajor < REQUIRED_MAJOR) {
  fail(
    `Node.js ${REQUIRED_MAJOR}.x is required for 短剧剧作引擎 Phase 0 (found ${process.version}). ` +
      `Use nvm/fnm/asdf with .nvmrc, or install Node ${REQUIRED_MAJOR} LTS.`,
  );
}

const userAgent = process.env.npm_config_user_agent ?? "";
const execPath = process.env.npm_execpath ?? "";
const isPnpm =
  userAgent.includes("pnpm") ||
  /pnpm/i.test(execPath) ||
  process.env.PNPM_SCRIPT_SRC_DIR != null ||
  process.env.npm_command === "run-script";

// When invoked directly via `node scripts/check-toolchain.cjs`, allow standalone check
// of node version only if --node-only is passed.
const nodeOnly = process.argv.includes("--node-only");

if (!nodeOnly) {
  // Prefer reading packageManager field for documentation; runtime pnpm version is checked when available.
  try {
    const { execSync } = require("node:child_process");
    const pnpmVersion = execSync("pnpm -v", { encoding: "utf8" }).trim();
    if (pnpmVersion !== REQUIRED_PNPM) {
      console.warn(
        `[check-toolchain] recommended pnpm is ${REQUIRED_PNPM} (found ${pnpmVersion}). ` +
          `Enable with: corepack enable && corepack prepare pnpm@${REQUIRED_PNPM} --activate`,
      );
      // Soft warning if major matches packageManager family; hard fail only if pnpm missing or major drift.
      const major = Number(pnpmVersion.split(".")[0]);
      if (!Number.isFinite(major) || major < 10) {
        fail(`pnpm >= 10.6 is required (found ${pnpmVersion || "none"}).`);
      }
    }
  } catch {
    fail(
      `pnpm is required. Install via Corepack: corepack enable && corepack prepare pnpm@${REQUIRED_PNPM} --activate`,
    );
  }

  if (userAgent && /yarn\//i.test(userAgent) && !/pnpm/i.test(userAgent)) {
    fail("Yarn is not supported. Use pnpm (Corepack) only.");
  }
  if (userAgent && /npm\//i.test(userAgent) && !/pnpm/i.test(userAgent) && !isPnpm) {
    // Direct node invocation won't have npm UA; only fail when clearly under npm install lifecycle.
    if (process.env.npm_lifecycle_event === "preinstall" || process.env.npm_lifecycle_event === "install") {
      fail("npm install is not supported for this workspace. Use pnpm install.");
    }
  }
}

console.log(
  `[check-toolchain] ok node=${process.version} contract=Node>=${REQUIRED_MAJOR} pnpm@${REQUIRED_PNPM}`,
);

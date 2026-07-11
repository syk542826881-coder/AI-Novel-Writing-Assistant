import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

test("creative cockpit routes are registered independently of dramaV1 flag", () => {
  const router = fs.readFileSync(path.join(root, "src/router/index.tsx"), "utf8");
  assert.match(router, /creative-cockpit/);
  assert.match(router, /CreativeCockpitPage/);
  // Must not wrap creative-cockpit inside dramaV1Enabled gate only.
  const dramaBlock = router.slice(
    router.indexOf("const dramaRoutes"),
    router.indexOf("const routes"),
  );
  assert.doesNotMatch(dramaBlock, /creative-cockpit/);
});

test("sidebar exposes beginner-facing creative cockpit entry", () => {
  const sidebar = fs.readFileSync(path.join(root, "src/components/layout/Sidebar.tsx"), "utf8");
  assert.match(sidebar, /\/creative-cockpit/);
  assert.match(sidebar, /短剧驾驶舱/);
});

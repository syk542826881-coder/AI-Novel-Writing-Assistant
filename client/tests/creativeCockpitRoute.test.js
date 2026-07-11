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

test("live path uses creative-workflow API client and not demo fixtures by default", () => {
  const page = fs.readFileSync(
    path.join(root, "src/pages/creativeCockpit/CreativeCockpitPage.tsx"),
    "utf8",
  );
  const hook = fs.readFileSync(
    path.join(root, "src/pages/creativeCockpit/domain/useLiveCockpit.ts"),
    "utf8",
  );
  const api = fs.readFileSync(path.join(root, "src/api/creativeWorkflow.ts"), "utf8");
  assert.match(page, /useLiveCockpit/);
  assert.match(page, /creative-cockpit\/demo/);
  assert.match(page, /demoMode/);
  assert.match(hook, /fetchLiveCockpitSnapshot|startLiveVerticalSlice/);
  assert.match(api, /\/creative-workflow\/tasks\//);
  assert.match(api, /confirmCreativeWorkflowStep/);
  assert.match(api, /resumeCreativeWorkflowTask/);
  assert.match(api, /getCreativeWorkflowExport/);
});

test("live controller maps confirm/resume/recover/export without inventing acceptance", () => {
  const controller = fs.readFileSync(
    path.join(root, "src/pages/creativeCockpit/domain/liveController.ts"),
    "utf8",
  );
  const projection = fs.readFileSync(
    path.join(root, "src/pages/creativeCockpit/domain/liveProjection.ts"),
    "utf8",
  );
  assert.match(controller, /confirmCreativeWorkflowStep/);
  assert.match(controller, /resumeCreativeWorkflowTask/);
  assert.match(controller, /getCreativeWorkflowExport/);
  assert.match(controller, /buildConfirmRequest/);
  assert.match(projection, /waiting_confirmation/);
  assert.match(projection, /assertAcceptedOnlyGraphSources/);
  assert.match(projection, /Never invents acceptance|never invent acceptance/i);
});

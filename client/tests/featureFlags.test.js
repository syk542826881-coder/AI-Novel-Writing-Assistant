import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

test("client dramaV1 flag source defaults off and uses truthy parser", () => {
  const source = fs.readFileSync(path.join(root, "src/config/featureFlags.ts"), "utf8");
  assert.match(source, /dramaV1Enabled/);
  assert.match(source, /VITE_DRAMA_V1_ENABLED/);
  assert.match(source, /isTruthyFlag/);
  assert.doesNotMatch(source, /dramaV1Enabled:\s*isEnabled\([^,]+,\s*true\)/);
});

test("router and sidebar gate /drama on dramaV1Enabled", () => {
  const router = fs.readFileSync(path.join(root, "src/router/index.tsx"), "utf8");
  const sidebar = fs.readFileSync(path.join(root, "src/components/layout/Sidebar.tsx"), "utf8");
  assert.match(router, /featureFlags\.dramaV1Enabled/);
  assert.match(sidebar, /featureFlags\.dramaV1Enabled/);
  assert.match(sidebar, /disabled:\s*!featureFlags\.dramaV1Enabled/);
});

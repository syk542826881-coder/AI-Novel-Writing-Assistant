const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const http = require("node:http");

const featureFlagsPath = path.join(__dirname, "../dist/config/featureFlags.js");
const appPath = path.join(__dirname, "../dist/app.js");

function loadFeatureFlags() {
  delete require.cache[require.resolve(featureFlagsPath)];
  return require(featureFlagsPath).featureFlags;
}

function loadCreateApp() {
  delete require.cache[require.resolve(featureFlagsPath)];
  delete require.cache[require.resolve(appPath)];
  return require(appPath).createApp;
}

function listen(app) {
  const server = http.createServer(app);
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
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

test("dramaV1Enabled defaults to false", () => {
  const previous = process.env.DRAMA_V1_ENABLED;
  delete process.env.DRAMA_V1_ENABLED;
  try {
    const flags = loadFeatureFlags();
    assert.equal(flags.dramaV1Enabled, false);
  } finally {
    if (previous === undefined) {
      delete process.env.DRAMA_V1_ENABLED;
    } else {
      process.env.DRAMA_V1_ENABLED = previous;
    }
  }
});

test("dramaV1Enabled accepts truthy enable values", () => {
  const previous = process.env.DRAMA_V1_ENABLED;
  try {
    for (const value of ["1", "true", "TRUE", "on", "yes"]) {
      process.env.DRAMA_V1_ENABLED = value;
      const flags = loadFeatureFlags();
      assert.equal(flags.dramaV1Enabled, true, `expected true for ${value}`);
    }
    for (const value of ["0", "false", "off", "no", ""]) {
      process.env.DRAMA_V1_ENABLED = value;
      const flags = loadFeatureFlags();
      assert.equal(flags.dramaV1Enabled, false, `expected false for ${value}`);
    }
  } finally {
    if (previous === undefined) {
      delete process.env.DRAMA_V1_ENABLED;
    } else {
      process.env.DRAMA_V1_ENABLED = previous;
    }
  }
});

test("GET /api/drama is gated by DRAMA_V1_ENABLED", async () => {
  const previous = process.env.DRAMA_V1_ENABLED;
  try {
    delete process.env.DRAMA_V1_ENABLED;
    {
      const createApp = loadCreateApp();
      const app = createApp();
      const { server, port } = await listen(app);
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/drama/projects`);
        assert.equal(response.status, 404);
        const body = await response.json();
        assert.equal(body.success, false);
        assert.match(String(body.error ?? ""), /未启用/);
      } finally {
        await closeServer(server);
      }
    }

    process.env.DRAMA_V1_ENABLED = "true";
    {
      const createApp = loadCreateApp();
      const app = createApp();
      const { server, port } = await listen(app);
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/drama/tracks`);
        assert.equal(response.status, 200);
        const body = await response.json();
        assert.equal(body.success, true);
        assert.ok(Array.isArray(body.data));
      } finally {
        await closeServer(server);
      }
    }
  } finally {
    if (previous === undefined) {
      delete process.env.DRAMA_V1_ENABLED;
    } else {
      process.env.DRAMA_V1_ENABLED = previous;
    }
  }
});

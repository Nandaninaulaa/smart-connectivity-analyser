const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

test("connectivity map handles denied/allowed location and tile-service failures in Chromium", () => {
  const runner = path.join(__dirname, "issue-15-map-browser.cjs");
  const result = spawnSync(process.execPath, [runner], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 120000
  });

  assert.equal(
    result.status,
    0,
    [result.stdout, result.stderr].filter(Boolean).join("\n") ||
      "Connectivity map browser scenarios failed."
  );
  assert.match(result.stdout, /Issue #15 browser scenarios passed/);
});

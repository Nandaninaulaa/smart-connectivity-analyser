const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const layoutCss = fs.readFileSync(path.join(__dirname, "..", "css", "layout.css"), "utf8");

test("dashboard sections default to full-width placement with responsive card spans", () => {
  assert.match(
    layoutCss,
    /\.dashboard-container > section\s*\{[^}]*grid-column:\s*1\s*\/\s*-1;/s
  );
  assert.match(layoutCss, /@media\s*\(min-width:\s*640px\)/);
  assert.match(layoutCss, /@media\s*\(min-width:\s*1024px\)/);
  assert.match(layoutCss, /\.dashboard-container > \.score-card\s*\{\s*grid-column:\s*span 4;/);
  assert.match(layoutCss, /\.dashboard-container > \.metrics-card\s*\{\s*grid-column:\s*span 8;/);
});

test("network history filter controls are outside the history toolbar", () => {
  assert.match(
    html,
    /id="exportJSON"[\s\S]*?<\/button>\s*<\/div>\s*<\/div>\s*<div\s+class="history-filters"/
  );
  assert.match(html, /class="history-toolbar flex/);
});

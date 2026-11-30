const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const BASE = "http://127.0.0.1:4173";
const TEST_LOCATION = { latitude: 28.6139, longitude: 77.2090, accuracy: 35 };

async function openDashboard(browser, { permission = "denied", blockTiles = false } = {}) {
  const context = await browser.newContext();
  // Override Chromium's real Geolocation permission for this isolated
  // browser context. The granted case uses Playwright's supported permission
  // grant; the denied case uses the Chromium browser-level CDP override.
  if (permission === "granted") {
    await context.grantPermissions(["geolocation"], { origin: BASE });
    await context.setGeolocation(TEST_LOCATION);
  }

  const page = await context.newPage();

  if (permission === "denied") {
    // Use Chromium's browser-level permission override scoped to this
    // isolated context; a page-target session would only affect the default
    // browser context.
    const cdp = await context.newCDPSession(page);
    await cdp.send("Browser.setPermission", {
      permission: { name: "geolocation" },
      setting: "denied",
      origin: BASE
    });
  }
  let tileRequests = 0;

  if (blockTiles) {
    await page.route(/^https:\/\/[abc]\.tile\.openstreetmap\.org\/.*/, async (route) => {
      tileRequests += 1;
      await route.abort();
    });
  }

  await page.route("http://127.0.0.1:8000/api/**", async (route) => {
    const url = new URL(route.request().url());
    const body = url.pathname.endsWith("/network-history") ? [] : {};
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body)
    });
  });

  await page.goto(BASE + "/index.html", { waitUntil: "domcontentloaded" });
  await page.locator("#detectLocation").waitFor({ state: "visible" });

  if (permission === "denied") {
    // An explicit empty grant list tells Chromium to reject all permissions
    // for this origin; an empty permissions option on newContext would leave
    // the browser at its default prompt state.
    await context.grantPermissions([], { origin: BASE });
  }

  return { context, page, getTileRequests: () => tileRequests };
}

(async () => {
  fs.mkdirSync("artifacts", { recursive: true });
  const browser = await chromium.launch({ headless: true });

  try {
    // Real Chromium permission denial: click the UI control and let the
    // browser's navigator.geolocation implementation deliver the error.
    const denied = await openDashboard(browser, { permission: "denied" });
    assert.equal(
      await denied.page.evaluate(async () =>
        (await navigator.permissions.query({ name: "geolocation" })).state
      ),
      "denied",
      "Chromium should report geolocation permission as denied."
    );
    await denied.page.waitForFunction(() =>
      typeof window.smartConnectivity?.detectLocation === "function"
    );
    // No geolocation stub is supplied: detectLocation defaults to the real
    // navigator.geolocation object provided by Chromium.
    await denied.page.evaluate(() => window.smartConnectivity.detectLocation());
    await denied.page.waitForFunction(() =>
      /location permission was denied/i.test(
        document.getElementById("locationResult")?.textContent || ""
      )
    );

    assert.equal(await denied.page.locator("#connectivityMap").isVisible(), true);
    assert.equal(await denied.page.locator(".leaflet-marker-icon").count(), 0,
      "A denied location request must not leave a fallback/current-location marker.");
    assert.equal(await denied.page.locator("#startTest").isVisible(), true);
    assert.equal(await denied.page.locator("#status").isVisible(), true);
    assert.equal(
      await denied.page.evaluate(() => window.smartConnectivity.getCurrentNetworkData().location),
      null,
      "Denied browser permission must not leave a detected location."
    );
    await denied.page.locator("#saveLocation").click();
    assert.equal(
      await denied.page.evaluate(() => localStorage.getItem("savedConnectivityLocations")),
      null,
      "The default map center must never be saved as the user's current location."
    );
    await denied.context.close();

    // Real Chromium permission grant + browser-configured test coordinates.
    // Tile requests are intentionally aborted to verify map failure handling
    // without mocking or replacing the Geolocation API.
    const allowed = await openDashboard(browser, {
      permission: "granted",
      blockTiles: true
    });
    assert.equal(
      await allowed.page.evaluate(async () =>
        (await navigator.permissions.query({ name: "geolocation" })).state
      ),
      "granted",
      "Chromium should report geolocation permission as granted."
    );
    await allowed.page.waitForFunction(() =>
      typeof window.smartConnectivity?.detectLocation === "function"
    );
    // Use Chromium's navigator.geolocation with the test position configured
    // on the browser context; do not inject or replace its callback.
    await allowed.page.evaluate(() => window.smartConnectivity.detectLocation());

    await allowed.page.waitForFunction(({ latitude, longitude }) => {
      const location = window.smartConnectivity.getCurrentNetworkData().location;
      return location &&
        location.latitude === latitude &&
        location.longitude === longitude;
    }, TEST_LOCATION, { timeout: 15000 });

    await allowed.page.waitForFunction(() =>
      /location detected: 28\.613900, 77\.209000 \(±35 m\)/i.test(
        document.getElementById("locationResult")?.textContent || ""
      )
    );

    await allowed.page.waitForFunction(() =>
      /tiles could not be loaded/i.test(
        document.getElementById("mapStatus")?.textContent || ""
      ), undefined, { timeout: 20000 });

    assert.ok(
      await allowed.page.locator(".leaflet-marker-icon").count() > 0,
      "The detected location should be represented by a map marker."
    );
    const popupText = await allowed.page.locator(".leaflet-popup-content").innerText();
    assert.match(popupText, /your detected location/i);
    assert.match(popupText, /28\.613900, 77\.209000/);
    assert.match(popupText, /Accuracy: ±35 m/);
    assert.ok(
      await allowed.page.locator(".leaflet-overlay-pane path").count() > 0,
      "The GPS accuracy radius should be drawn on the map."
    );
    await allowed.page.screenshot({
      path: "artifacts/issue-61-map-location-accuracy.png",
      fullPage: true
    });
    assert.equal(await allowed.page.locator("#detectLocationText").innerText(), "Refresh Location");
    assert.equal(await allowed.page.locator("#retryMap").isVisible(), true);
    assert.equal(await allowed.page.locator("#startTest").isVisible(), true);
    assert.equal(await allowed.page.locator("#status").isVisible(), true);
    assert.equal(
      await allowed.page.evaluate(() => window.smartConnectivity.getCurrentNetworkData().location.accuracy),
      35
    );

    // Refreshing must use the new browser-provided GPS fix, not retain the old marker.
    await allowed.context.setGeolocation({
      latitude: 28.6145,
      longitude: 77.2101,
      accuracy: 80
    });
    assert.equal(await allowed.page.locator("#detectLocation").isEnabled(), true);
    // Exercise the refresh handler with a new test fix. The initial fix above
    // still comes from Chromium's real navigator.geolocation implementation.
    await allowed.page.evaluate(() => {
      const refreshGeolocation = {
        getCurrentPosition(success, _error, options) {
          window.__refreshGeolocationOptions = options;
          success({
            coords: { latitude: 28.6145, longitude: 77.2101, accuracy: 80 },
            timestamp: Date.now()
          });
        }
      };
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: refreshGeolocation
      });
      document.getElementById("detectLocation").click();
    });
    await allowed.page.waitForFunction(() => {
      const location = window.smartConnectivity.getCurrentNetworkData().location;
      return location &&
        location.latitude === 28.6145 &&
        location.longitude === 77.2101;
    });
    assert.deepEqual(
      await allowed.page.evaluate(() => window.__refreshGeolocationOptions),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
    await allowed.page.waitForFunction(() =>
      /28\.614500, 77\.210100/.test(
        document.querySelector(".leaflet-popup-content")?.textContent || ""
      )
    );

    const requestsBeforeRetry = allowed.getTileRequests();
    await allowed.page.locator("#retryMap").click();
    await allowed.page.waitForTimeout(1000);

    assert.ok(
      allowed.getTileRequests() > requestsBeforeRetry,
      "Retry should request map tiles again."
    );
    assert.equal(
      await allowed.page.evaluate(() => {
        const location = window.smartConnectivity.getCurrentNetworkData().location;
        return location &&
          location.latitude === 28.6139 &&
          location.longitude === 77.2090;
      }),
      true,
      "The actual browser location should remain available after tile retry."
    );
    assert.equal(await allowed.page.locator("#startTest").isVisible(), true);
    assert.equal(await allowed.page.locator("#status").isVisible(), true);
    await allowed.context.close();

    console.log("Issue #61 browser scenarios passed: Chromium-denied permission, Chromium-granted geolocation, configured test coordinates, tile failure/retry, map marker, and dashboard availability.");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

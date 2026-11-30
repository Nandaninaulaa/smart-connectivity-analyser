const { chromium } = require("playwright");
const assert = require("node:assert/strict");

const BASE = "http://127.0.0.1:4173";

async function openDashboard(browser, permissions = [], blockTiles = false) {
  const context = await browser.newContext({ permissions });
  const page = await context.newPage();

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

  await page.goto(`${BASE}/index.html`, { waitUntil: "domcontentloaded" });
  await page.locator("#detectLocation").waitFor({ state: "visible" });
  return { context, page, getTileRequests: () => tileRequests };
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    // Denied permission: the location message is clear and the rest of the dashboard stays usable.
    const denied = await openDashboard(browser);
    const deniedCdp = await denied.context.newCDPSession(denied.page);
    await deniedCdp.send("Browser.setPermission", {
      permission: { name: "geolocation" },
      setting: "denied",
      origin: BASE
    });
    await denied.page.evaluate(() => {
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: {
          getCurrentPosition(_onSuccess, onError) {
            onError({ code: 1 });
          }
        }
      });
    });
    await denied.page.locator("#detectLocation").click();
    await denied.page.waitForFunction(() =>
      /permission was denied/i.test(
        document.getElementById("locationResult")?.textContent || ""
      ), undefined, { timeout: 15000 });
    assert.equal(await denied.page.locator("#startTest").isVisible(), true);
    assert.equal(await denied.page.locator("#connectivityMap").isVisible(), true);
    await denied.context.close();

    // Allowed permission + blocked tiles: detected location is applied and tile retry is offered.
    const allowed = await openDashboard(browser, ["geolocation"], true);
    await allowed.context.setGeolocation({ latitude: 28.6139, longitude: 77.2090 });
    await allowed.page.waitForFunction(() => typeof window.L !== "undefined", undefined, { timeout: 20000 });
    await allowed.page.locator("#detectLocation").click();
    await allowed.page.waitForFunction(() =>
      /map is centered on your approximate area/i.test(
        document.getElementById("locationResult")?.textContent || ""
      ), undefined, { timeout: 15000 });
    await allowed.page.waitForFunction(() =>
      /tiles could not be loaded/i.test(
        document.getElementById("mapStatus")?.textContent || ""
      ), undefined, { timeout: 20000 });

    assert.equal(await allowed.page.locator("#retryMap").isVisible(), true);
    assert.equal(await allowed.page.locator("#startTest").isVisible(), true);
    assert.equal(await allowed.page.locator("#networkChart").isVisible(), true);

    const requestsBeforeRetry = allowed.getTileRequests();
    await allowed.page.locator("#retryMap").click();
    await allowed.page.waitForTimeout(1000);
    assert.ok(allowed.getTileRequests() > requestsBeforeRetry,
      "Retry should request map tiles again.");
    assert.equal(await allowed.page.locator("#startTest").isVisible(), true);
    await allowed.context.close();

    console.log("Issue #15 browser scenarios passed: denied location, allowed location, tile failure/retry, and dashboard availability.");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

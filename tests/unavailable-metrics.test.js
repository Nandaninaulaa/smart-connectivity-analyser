/**
 * Unavailable measurements must stay distinguishable from real zeros
 * (issue #2): a missing, failed or invalid value is "unavailable", never
 * 0, never part of an average, and the dashboard says so.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
    isValidMeasurement,
    firstValidMeasurement,
    listUnavailableMetrics,
    describeUnavailableMetrics,
    resolveDashboardDisplayState,
    normalizeHistoryItem,
    loadNetworkHistory,
    applyBackendMetrics,
    clearLiveMetrics,
    getCurrentMetrics
} = require("../js/script.js");

// ------------------------------------------------------------
// What counts as a measurement
// ------------------------------------------------------------

test("a real zero is a valid measurement", () => {
    assert.equal(isValidMeasurement(0), true);
    assert.equal(isValidMeasurement("0"), true);
    assert.equal(isValidMeasurement(0, 100), true);
    assert.equal(isValidMeasurement(12.5), true);
    assert.equal(isValidMeasurement("7"), true);
});

test("missing, blank and non-numeric values are not measurements", () => {
    for (const value of [
        null, undefined, "", "   ", "abc", "NaN", NaN,
        Infinity, -Infinity, true, false, [], [5], {}, () => 0
    ]) {
        assert.equal(
            isValidMeasurement(value),
            false,
            `${String(value)} must not be a measurement`
        );
    }
});

test("negative and out-of-range values are not measurements", () => {
    assert.equal(isValidMeasurement(-1), false);
    assert.equal(isValidMeasurement(-0.001), false);
    assert.equal(isValidMeasurement(100, 100), true);
    assert.equal(isValidMeasurement(100.01, 100), false);
});

test("the first valid measurement wins and 0 is not skipped", () => {
    assert.equal(firstValidMeasurement([null, 0, 5]), 0);
    assert.equal(firstValidMeasurement([null, "", -3, 8]), 8);
    assert.equal(firstValidMeasurement([null, undefined, "x"]), null);
    assert.equal(firstValidMeasurement([150, 90], 100), 90);
    assert.equal(firstValidMeasurement([]), null);
});

// ------------------------------------------------------------
// Which metrics are unavailable
// ------------------------------------------------------------

test("lists unavailable metrics and never counts a zero as unavailable", () => {
    assert.deepEqual(
        listUnavailableMetrics({
            download: 0,
            upload: 0,
            ping: 0,
            jitter: 0,
            packetLoss: 0
        }),
        []
    );
    assert.deepEqual(
        listUnavailableMetrics({
            download: 50,
            upload: null,
            ping: undefined,
            jitter: -1,
            packetLoss: 100.5
        }),
        ["upload speed", "ping", "jitter", "packet loss"]
    );
    assert.equal(listUnavailableMetrics({}).length, 5);
    assert.equal(listUnavailableMetrics(null).length, 5);
});

test("the unavailable message names the metrics and says it is not zero", () => {
    assert.equal(describeUnavailableMetrics([]), "");
    assert.match(describeUnavailableMetrics(["ping"]), /Could not measure ping\./);
    assert.match(
        describeUnavailableMetrics(["ping", "jitter"]),
        /Could not measure ping and jitter\./
    );
    assert.match(
        describeUnavailableMetrics(["ping", "jitter", "packet loss"]),
        /ping, jitter and packet loss/
    );
    assert.match(describeUnavailableMetrics(["ping"]), /not a value of 0/);
});

// ------------------------------------------------------------
// Dashboard display state
// ------------------------------------------------------------

const MEASURED = { download: 50, upload: 10, ping: 20, jitter: 2, packetLoss: 0 };

test("a partly failed live test reports what could not be measured", () => {
    const display = resolveDashboardDisplayState({
        ...MEASURED,
        ping: null,
        jitter: null
    });

    assert.equal(display.ping, "Unavailable");
    assert.equal(display.jitter, "Unavailable");
    assert.deepEqual(display.unavailableMetrics, ["ping", "jitter"]);
    assert.match(display.unavailableNote, /Could not measure ping and jitter/);
});

test("real zero values are shown as zero, not as unavailable", () => {
    const display = resolveDashboardDisplayState({
        ...MEASURED,
        ping: 0,
        packetLoss: 0
    });

    assert.equal(display.ping, "0.0");
    assert.equal(display.packetLoss, "0.0");
    assert.equal(display.unavailableNote, "");
});

test("no note on an empty dashboard, while testing, offline or restored", () => {
    const empty = resolveDashboardDisplayState({});
    assert.equal(empty.unavailableNote, "");

    const partial = { ...MEASURED, ping: null };
    assert.equal(
        resolveDashboardDisplayState(partial, { isTesting: true }).unavailableNote,
        ""
    );
    assert.equal(
        resolveDashboardDisplayState(partial, { isOffline: true }).unavailableNote,
        ""
    );
    assert.equal(
        resolveDashboardDisplayState(partial, { isHistoryRestored: true })
            .unavailableNote,
        ""
    );
    assert.notEqual(resolveDashboardDisplayState(partial).unavailableNote, "");
});

// ------------------------------------------------------------
// History records and session statistics
// ------------------------------------------------------------

test("history records keep missing values as null and real zeros as 0", () => {
    const missing = normalizeHistoryItem({
        timestamp: "2026-11-01T00:00:00Z",
        ping_ms: null,
        jitter_ms: undefined,
        download_mbps: "",
        packet_loss: null
    });
    assert.equal(missing.ping, null);
    assert.equal(missing.jitter, null);
    assert.equal(missing.download_mbps, null);
    assert.equal(missing.packet_loss, null);

    const zero = normalizeHistoryItem({
        timestamp: "2026-11-01T00:00:00Z",
        ping_ms: 0,
        jitter_ms: 0,
        download_mbps: 0,
        packet_loss: 0,
        connectivity_score: 0
    });
    assert.equal(zero.ping, 0);
    assert.equal(zero.jitter, 0);
    assert.equal(zero.download_mbps, 0);
    assert.equal(zero.packet_loss, 0);
    assert.equal(zero.connectivity_score, 0);
});

test("history records reject negative, out-of-range and non-numeric values", () => {
    const item = normalizeHistoryItem({
        timestamp: "2026-11-01T00:00:00Z",
        ping_ms: -5,
        jitter_ms: "abc",
        download_mbps: true,
        upload_mbps: -1,
        packet_loss: 150,
        connectivity_score: 101
    });

    assert.equal(item.ping, null);
    assert.equal(item.jitter, null);
    assert.equal(item.download_mbps, null);
    assert.equal(item.upload_mbps, null);
    assert.equal(item.packet_loss, null);
    assert.equal(item.connectivity_score, null);
});

function fakeElement() {
    return {
        textContent: "",
        title: "",
        hidden: false,
        value: "",
        dataset: {},
        style: {},
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        setAttribute() {},
        addEventListener() {},
        appendChild() {},
        getContext: () => null
    };
}

async function sessionStatisticsFor(records) {
    const originalDocument = global.document;
    const originalFetch = global.fetch;
    const originalConsoleError = console.error;
    const elements = {};

    global.document = {
        getElementById: (id) => (elements[id] = elements[id] || fakeElement()),
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: fakeElement,
        addEventListener() {},
        body: fakeElement()
    };
    global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => records
    });
    console.error = () => {}; // Chart.js is not loaded under Node.

    try {
        await loadNetworkHistory("all");
        return {
            averagePing: elements.averagePing.textContent,
            averageSpeed: elements.averageSpeed.textContent,
            peakSpeed: elements.peakSpeed.textContent
        };
    } finally {
        global.document = originalDocument;
        global.fetch = originalFetch;
        console.error = originalConsoleError;
    }
}

const at = (hour) => `2026-11-01T${String(hour).padStart(2, "0")}:00:00Z`;

test("session statistics show unavailable, not 0, when nothing was measured", async () => {
    const stats = await sessionStatisticsFor([
        { timestamp: at(0), ping_ms: null, download_mbps: null }
    ]);

    assert.deepEqual(stats, {
        averagePing: "—",
        averageSpeed: "—",
        peakSpeed: "—"
    });
});

test("session statistics keep a real zero", async () => {
    const stats = await sessionStatisticsFor([
        { timestamp: at(0), ping_ms: 0, download_mbps: 0 }
    ]);

    assert.equal(stats.averagePing, "0.00 ms");
    assert.equal(stats.averageSpeed, "0.00 Mbps");
});

test("averages exclude unavailable values but include real zeros", async () => {
    const stats = await sessionStatisticsFor([
        { timestamp: at(0), ping_ms: null, download_mbps: null },
        { timestamp: at(1), ping_ms: 0, download_mbps: 0 },
        { timestamp: at(2), ping_ms: 30, download_mbps: 50 }
    ]);

    // (0 + 30) / 2, not (0 + 30) / 3 and not (0 + 0 + 30) / 3.
    assert.equal(stats.averagePing, "15.00 ms");
    assert.equal(stats.averageSpeed, "25.00 Mbps");
    assert.equal(stats.peakSpeed, "50.00 Mbps");
});

test("invalid values are excluded from averages", async () => {
    const stats = await sessionStatisticsFor([
        { timestamp: at(0), ping_ms: -5, download_mbps: -1 },
        { timestamp: at(1), ping_ms: "abc", download_mbps: true },
        { timestamp: at(2), ping_ms: 40, download_mbps: 20 }
    ]);

    assert.equal(stats.averagePing, "40.00 ms");
    assert.equal(stats.averageSpeed, "20.00 Mbps");
    assert.equal(stats.peakSpeed, "20.00 Mbps");
});

test("with no history the statistics show unavailable", async () => {
    const stats = await sessionStatisticsFor([]);

    assert.equal(stats.averagePing, "—");
    assert.equal(stats.averageSpeed, "—");
});

// ------------------------------------------------------------
// Live results from the backend
// ------------------------------------------------------------

test("an unreachable result keeps ping unavailable and loss at 100", () => {
    clearLiveMetrics();
    applyBackendMetrics({
        ping_ms: null,
        jitter_ms: null,
        packet_loss: 100,
        status: "unreachable"
    });

    const metrics = getCurrentMetrics();
    assert.equal(metrics.ping, null);
    assert.equal(metrics.jitter, null);
    assert.equal(metrics.packetLoss, 100);
});

test("a measured zero from the backend is kept as zero", () => {
    clearLiveMetrics();
    applyBackendMetrics({ ping_ms: 0, jitter_ms: 0, packet_loss: 0 });

    const metrics = getCurrentMetrics();
    assert.equal(metrics.ping, 0);
    assert.equal(metrics.jitter, 0);
    assert.equal(metrics.packetLoss, 0);
});

test("invalid backend values are ignored, never stored as 0", () => {
    clearLiveMetrics();
    applyBackendMetrics({ ping_ms: -3, jitter_ms: "x", packet_loss: 250 });

    const metrics = getCurrentMetrics();
    assert.equal(metrics.ping, null);
    assert.equal(metrics.jitter, null);
    assert.equal(metrics.packetLoss, null);
});

// ------------------------------------------------------------
// Initial page content
// ------------------------------------------------------------

test("the page does not show zero before any measurement exists", () => {
    const html = fs.readFileSync(
        path.join(__dirname, "..", "index.html"),
        "utf8"
    );
    const initial = (id) =>
        new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html)?.[1].trim();

    assert.equal(initial("averageSpeed"), "—");
    assert.equal(initial("averagePing"), "—");
    assert.equal(initial("peakSpeed"), "—");
    assert.match(html, /id="metricsUnavailableNote"[^>]*\bhidden\b/);
});

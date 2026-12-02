const { describe, test } = require("node:test");
const assert = require("node:assert/strict");

const {
    DEFAULT_ALERT_THRESHOLDS,
    validateAlertThresholds,
    evaluateNetworkAlerts,
    classifyNetworkQuality
} = require("../js/alert-thresholds.js");

const { applyThresholdQualityStatus } = require("../js/script.js");

describe("configurable network alert thresholds", () => {
    test("uses the legacy warning defaults", () => {
        assert.deepEqual(DEFAULT_ALERT_THRESHOLDS, {
            latency_ms: 100,
            jitter_ms: 20,
            packet_loss_percent: 2
        });
    });

    test("accepts complete custom values", () => {
        assert.deepEqual(validateAlertThresholds({
            latency_ms: 75,
            jitter_ms: 12.5,
            packet_loss_percent: 1.5
        }), {
            latency_ms: 75,
            jitter_ms: 12.5,
            packet_loss_percent: 1.5
        });
    });

    test("rejects missing, empty, non-numeric and out-of-range values", () => {
        assert.throws(() => validateAlertThresholds({
            latency_ms: 100,
            jitter_ms: 20
        }), /Missing required/);
        assert.throws(() => validateAlertThresholds({
            latency_ms: "",
            jitter_ms: 20,
            packet_loss_percent: 2
        }), /finite number/);
        assert.throws(() => validateAlertThresholds({
            latency_ms: 5001,
            jitter_ms: 20,
            packet_loss_percent: 2
        }), /between/);
        assert.throws(() => validateAlertThresholds({
            latency_ms: 100,
            jitter_ms: 20,
            packet_loss_percent: 101
        }), /between/);
        assert.throws(() => validateAlertThresholds({
            latency_ms: true,
            jitter_ms: 20,
            packet_loss_percent: 2
        }), /finite number/);
    });

    test("does not create alerts for unavailable metrics", () => {
        assert.deepEqual(evaluateNetworkAlerts({
            latency_ms: null,
            jitter_ms: undefined,
            packet_loss_percent: null
        }), []);
    });

    test("does not add jitter warnings with legacy defaults", () => {
        assert.deepEqual(evaluateNetworkAlerts({
            latency_ms: 40,
            jitter_ms: 80,
            packet_loss_percent: 0
        }), []);
    });

    test("allows jitter warnings when a custom threshold is configured", () => {
        const alerts = evaluateNetworkAlerts({
            jitter_ms: 15
        }, {
            ...DEFAULT_ALERT_THRESHOLDS,
            jitter_ms: 10
        });
        assert.equal(alerts.length, 1);
        assert.equal(alerts[0].metric, "jitter_ms");
    });

    test("uses configured limits in alert explanations", () => {
        const alerts = evaluateNetworkAlerts({
            latency_ms: 80,
            jitter_ms: 15,
            packet_loss_percent: 3
        }, {
            latency_ms: 50,
            jitter_ms: 10,
            packet_loss_percent: 2
        });
        assert.equal(alerts.length, 3);
        assert.match(alerts[0].message, /80ms.*50ms/);
        assert.match(alerts[1].message, /15ms.*10ms/);
        assert.match(alerts[2].message, /3%.*2%/);
    });

    test("preserves legacy dashboard classification at defaults", () => {
        assert.equal(classifyNetworkQuality({ latency_ms: 75 }), null);
    });

    test("applies configured quality status when thresholds are stricter or more relaxed", () => {
        const original = { status: "Poor", dotClass: "poor", source: "score" };

        const relaxed = applyThresholdQualityStatus(original, "good");
        assert.deepEqual(relaxed, {
            status: "Good",
            dotClass: "good",
            source: "score"
        });

        const stricter = applyThresholdQualityStatus(original, "excellent");
        assert.deepEqual(stricter, {
            status: "Excellent",
            dotClass: "excellent",
            source: "score"
        });

        assert.equal(applyThresholdQualityStatus(original, null), original);
    });

    test("retains four status levels for custom thresholds", () => {
        const thresholds = {
            latency_ms: 100,
            jitter_ms: 20,
            packet_loss_percent: 2
        };
        assert.equal(classifyNetworkQuality({ latency_ms: 20 }, {
            ...thresholds, latency_ms: 40
        }), "excellent");
        assert.equal(classifyNetworkQuality({ latency_ms: 30 }, {
            ...thresholds, latency_ms: 40
        }), "good");
        assert.equal(classifyNetworkQuality({ latency_ms: 60 }, {
            ...thresholds, latency_ms: 40
        }), "fair");
        assert.equal(classifyNetworkQuality({ latency_ms: 100 }, {
            ...thresholds, latency_ms: 40
        }), "poor");
    });
});

/* Shared validation and evaluation for configurable network alerts. */

const DEFAULT_ALERT_THRESHOLDS = Object.freeze({
    latency_ms: 100,
    jitter_ms: 20,
    packet_loss_percent: 2
});

const ALERT_THRESHOLD_RANGES = Object.freeze({
    latency_ms: [0, 5000, "ms"],
    jitter_ms: [0, 1000, "ms"],
    packet_loss_percent: [0, 100, "%"]
});

function validateAlertThresholds(values) {
    if (!values || typeof values !== "object" || Array.isArray(values)) {
        throw new Error("Threshold configuration must be an object.");
    }

    const names = Object.keys(DEFAULT_ALERT_THRESHOLDS);
    const unknown = Object.keys(values).filter((name) => !names.includes(name));
    const missing = names.filter((name) => !Object.prototype.hasOwnProperty.call(values, name));

    if (unknown.length) {
        throw new Error("Unsupported threshold: " + unknown.join(", ") + ".");
    }
    if (missing.length) {
        throw new Error("Missing required threshold: " + missing.join(", ") + ".");
    }

    const normalized = {};
    for (const name of names) {
        const raw = values[name];
        const [minimum, maximum, unit] = ALERT_THRESHOLD_RANGES[name];
        if (typeof raw !== "number" || !Number.isFinite(raw)) {
            throw new Error(name + " must be a finite number measured in " + unit + ".");
        }
        if (raw < minimum || raw > maximum) {
            throw new Error(name + " must be between " + minimum + " and " + maximum + " " + unit + ".");
        }
        normalized[name] = raw;
    }
    return normalized;
}

function evaluateNetworkAlerts(metrics, thresholds = DEFAULT_ALERT_THRESHOLDS) {
    const config = validateAlertThresholds(thresholds);
    const defaultsInUse = Object.keys(DEFAULT_ALERT_THRESHOLDS).every(
        (name) => config[name] === DEFAULT_ALERT_THRESHOLDS[name]
    );
    const sources = {
        latency_ms: ["latency_ms", "ping_ms", "ping"],
        jitter_ms: ["jitter_ms", "jitter"],
        packet_loss_percent: ["packet_loss_percent", "packet_loss"]
    };
    const labels = {
        latency_ms: "Latency",
        jitter_ms: "Jitter",
        packet_loss_percent: "Packet loss"
    };
    const alerts = [];

    for (const name of Object.keys(sources)) {
        // Legacy dashboard recommendations did not warn on jitter by default.
        if (name === "jitter_ms" && defaultsInUse) continue;
        const key = sources[name].find((candidate) => metrics?.[candidate] !== undefined && metrics[candidate] !== null);
        if (!key) continue;
        const value = metrics[key];
        if (typeof value !== "number" || !Number.isFinite(value)) continue;
        if (value <= config[name]) continue;

        const unit = ALERT_THRESHOLD_RANGES[name][2];
        alerts.push({
            metric: name,
            value,
            threshold: config[name],
            unit,
            message: labels[name] + " " + value + unit + " exceeds the " + config[name] + unit + " warning threshold."
        });
    }
    return alerts;
}

function classifyNetworkQuality(metrics, thresholds = DEFAULT_ALERT_THRESHOLDS) {
    const config = validateAlertThresholds(thresholds);
    if (Object.keys(config).every((name) => config[name] === DEFAULT_ALERT_THRESHOLDS[name])) {
        return null;
    }

    const sources = {
        latency_ms: ["latency_ms", "ping_ms", "ping"],
        jitter_ms: ["jitter_ms", "jitter"],
        packet_loss_percent: ["packet_loss_percent", "packet_loss"]
    };
    let severity = 0;
    let hasMeasurement = false;

    for (const name of Object.keys(sources)) {
        const key = sources[name].find((candidate) => metrics?.[candidate] !== undefined && metrics[candidate] !== null);
        if (!key) continue;
        const value = metrics[key];
        if (typeof value !== "number" || !Number.isFinite(value)) continue;
        hasMeasurement = true;
        const threshold = config[name];
        const ratio = threshold === 0 ? (value > 0 ? Infinity : 0) : value / threshold;
        severity = Math.max(severity, ratio > 2 ? 3 : ratio > 1 ? 2 : ratio > 0.5 ? 1 : 0);
    }

    return hasMeasurement ? ["excellent", "good", "fair", "poor"][severity] : null;
}

if (typeof globalThis !== "undefined") {
    globalThis.DEFAULT_ALERT_THRESHOLDS = DEFAULT_ALERT_THRESHOLDS;
    globalThis.validateAlertThresholds = validateAlertThresholds;
    globalThis.evaluateNetworkAlerts = evaluateNetworkAlerts;
    globalThis.classifyNetworkQuality = classifyNetworkQuality;
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        DEFAULT_ALERT_THRESHOLDS,
        validateAlertThresholds,
        evaluateNetworkAlerts,
        classifyNetworkQuality
    };
}

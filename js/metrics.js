/**
 * Metric Validation & Formatting Module
 *
 * Pure, side-effect-free helpers for validating and formatting
 * network performance metrics. Works in both browser (globals) and Node.js.
 */

(function (root) {
    "use strict";

    const METRIC_UNITS = Object.freeze({
    download: "Mbps",
    download_mbps: "Mbps",
    upload: "Mbps",
    upload_mbps: "Mbps",
    ping: "ms",
    ping_ms: "ms",
    jitter: "ms",
    jitter_ms: "ms",
    packetLoss: "%",
    packet_loss: "%"
});

function isValidMetric(value) {
    return (
        value !== null &&
        value !== undefined &&
        value !== "" &&
        typeof value !== "boolean" &&
        Number.isFinite(Number(value))
    );
}

function safeNumber(value, fallback = null) {
    return isValidMetric(value) ? Number(value) : fallback;
}

function firstValid(...values) {
    for (const value of values) {
        if (isValidMetric(value)) return Number(value);
    }
    return null;
}

/*
   Network measurements are never negative, and percentages never exceed
   100. isValidMetric() only checks that a value is a number (latitude and
   longitude can be negative), so measurements use these stricter checks.
   A real 0 is a valid measurement; null, blank, boolean, non-numeric,
   negative and out-of-range values are "unavailable" and are never
   turned into 0.
*/

const MEASUREMENT_LIMITS = Object.freeze({
    download: Infinity,
    upload: Infinity,
    ping: Infinity,
    jitter: Infinity,
    packetLoss: 100
});

const MEASUREMENT_LABELS = Object.freeze({
    download: "download speed",
    upload: "upload speed",
    ping: "ping",
    jitter: "jitter",
    packetLoss: "packet loss"
});

function isValidMeasurement(value, max = Infinity) {
    // Only numbers and non-blank numeric strings: Number([]) and
    // Number("  ") are 0, and Number([5]) is 5, which must not count as
    // measurements.
    return (
        (typeof value === "number" ||
            (typeof value === "string" && value.trim() !== "")) &&
        isValidMetric(value) &&
        Number(value) >= 0 &&
        Number(value) <= max
    );
}

function firstValidMeasurement(values, max = Infinity) {
    for (const value of values) {
        if (isValidMeasurement(value, max)) return Number(value);
    }
    return null;
}

/**
 * Labels of the measurements in `metrics` that are unavailable
 * (missing, failed or invalid). A real 0 is available.
 */
function listUnavailableMetrics(metrics = {}) {
    return Object.keys(MEASUREMENT_LABELS)
        .filter(
            (key) =>
                !isValidMeasurement(
                    metrics?.[key],
                    MEASUREMENT_LIMITS[key]
                )
        )
        .map((key) => MEASUREMENT_LABELS[key]);
}

function isValidMetricNumber(value) {
    if (
        value === null ||
        value === undefined ||
        value === "" ||
        typeof value === "boolean" ||
        typeof value === "object" ||
        (typeof value === "string" && value.trim() === "")
    ) {
        return false;
    }

    return Number.isFinite(Number(value));
}

function formatNumber(value, decimals = 1) {
    if (!isValidMetricNumber(value)) {
        return "--";
    }

    return Number(value).toFixed(decimals);
}

function formatMetric(value, unitOrDecimals = "", decimals = 1) {
    if (!isValidMetricNumber(value)) {
        return "Unavailable";
    }

    // Maintain compatibility with existing formatMetric(value, 2) calls.
    let unit = "";

    if (typeof unitOrDecimals === "number") {
        decimals = unitOrDecimals;
    } else {
        unit = unitOrDecimals || "";
    }

    const formatted = Number(value).toFixed(decimals);

    return unit ? `${formatted} ${unit}` : formatted;
}

function formatNetworkMetric(metricType, value, decimals = 1) {
    const unit = METRIC_UNITS[metricType] || "";

    return formatMetric(value, unit, decimals);
}

    if (typeof root !== "undefined") {
        root.METRIC_UNITS = METRIC_UNITS;
        root.isValidMetric = isValidMetric;
        root.safeNumber = safeNumber;
        root.firstValid = firstValid;
        root.isValidMeasurement = isValidMeasurement;
        root.firstValidMeasurement = firstValidMeasurement;
        root.listUnavailableMetrics = listUnavailableMetrics;
        root.isValidMetricNumber = isValidMetricNumber;
        root.formatNumber = formatNumber;
        root.formatMetric = formatMetric;
        root.formatNetworkMetric = formatNetworkMetric;
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            METRIC_UNITS,
            isValidMetric,
            safeNumber,
            firstValid,
            isValidMeasurement,
            firstValidMeasurement,
            listUnavailableMetrics,
            isValidMetricNumber,
            formatNumber,
            formatMetric,
            formatNetworkMetric
        };
    }
})(typeof globalThis !== "undefined" ? globalThis : this);

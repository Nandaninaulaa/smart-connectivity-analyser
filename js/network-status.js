/**
 * Network Status & Type Detection Module
 *
 * Pure helpers for resolving browser connection state, offline status,
 * connectivity indicator badges, and dashboard display state.
 * Works in both browser (globals) and Node.js.
 */

(function (root) {
    "use strict";

    const _metricsMod =
        typeof root.formatMetric !== "undefined"
            ? {
                formatMetric: root.formatMetric,
                listUnavailableMetrics: root.listUnavailableMetrics
            }
            : require("./metrics.js");

    const _scoreMod =
        typeof root.calculateConnectivityScore !== "undefined"
            ? { calculateConnectivityScore: root.calculateConnectivityScore }
            : require("./connectivity-score.js");

function getBrowserConnection() {
    if (typeof navigator === "undefined") return null;

    return (
        navigator.connection ||
        navigator.mozConnection ||
        navigator.webkitConnection ||
        null
    );
}

function resolveNetworkType(connection, isOnline = true) {
    if (!isOnline) {
        return {
            type: "Offline",
            detail: "No internet connection",
            isKnown: true,
            effectiveType: null
        };
    }

    if (!connection || typeof connection !== "object") {
        return {
            type: "Unknown",
            detail: "Network Information API not supported by browser",
            isKnown: false,
            effectiveType: null
        };
    }

    const rawType = typeof connection.type === "string"
        ? connection.type.toLowerCase().trim()
        : "";

    const rawEffectiveType = typeof connection.effectiveType === "string"
        ? connection.effectiveType.toLowerCase().trim()
        : null;

    if (rawType === "none") {
        return {
            type: "Offline",
            detail: "No active network connection",
            isKnown: true,
            effectiveType: null
        };
    }

    if (rawType === "wifi" || rawType === "wlan") {
        return {
            type: "Wi-Fi",
            detail: "Wi-Fi connection",
            isKnown: true,
            effectiveType: rawEffectiveType
        };
    }

    if (rawType === "cellular" || rawType === "mobile" || rawType.startsWith("cellular")) {
        const speedContext = rawEffectiveType
            ? `Cellular (~${rawEffectiveType.toUpperCase()} speed tier, generation unverified)`
            : "Cellular connection (generation unverified)";

        return {
            type: "Mobile",
            detail: speedContext,
            isKnown: true,
            effectiveType: rawEffectiveType
        };
    }

    if (rawType === "ethernet") {
        return {
            type: "Ethernet",
            detail: "Wired ethernet connection",
            isKnown: true,
            effectiveType: rawEffectiveType
        };
    }

    if (rawType === "bluetooth") {
        return {
            type: "Bluetooth",
            detail: "Bluetooth tethering connection",
            isKnown: true,
            effectiveType: rawEffectiveType
        };
    }

    if (rawType === "wimax") {
        return {
            type: "WiMAX",
            detail: "WiMAX wireless connection",
            isKnown: true,
            effectiveType: rawEffectiveType
        };
    }

    // When connection.type is missing, "other", "unknown", or unrecognized:
    // Do NOT treat effectiveType (e.g. "3g" or "4g") as confirmed network type.
    const speedTierNote = rawEffectiveType
        ? `Estimated ~${rawEffectiveType.toUpperCase()} speed tier (medium unverified)`
        : "Network type not reported by browser";

    return {
        type: "Unknown",
        detail: speedTierNote,
        isKnown: false,
        effectiveType: rawEffectiveType
    };
}

function isDeviceOffline(
    connection = getBrowserConnection(),
    isOnline = typeof navigator !== "undefined" && typeof navigator.onLine === "boolean"
        ? navigator.onLine
        : true
) {
    return resolveNetworkType(connection, isOnline).type === "Offline";
}

function resolveConnectivityIndicator(
    score,
    { isOffline = false, isTesting = false } = {}
) {
    if (isOffline) {
        return {
            status: "Offline",
            dotClass: "disconnected",
            score: 0
        };
    }

    const numericScore = Number.isFinite(Number(score))
        ? Math.max(0, Number(score))
        : 0;

    if (isTesting) {
        return {
            status: "Testing",
            dotClass: "testing",
            score: numericScore
        };
    }

    if (numericScore >= 80) {
        return { status: "Excellent", dotClass: "excellent", score: numericScore };
    }

    if (numericScore >= 60) {
        return { status: "Good", dotClass: "good", score: numericScore };
    }

    if (numericScore >= 40) {
        return { status: "Fair", dotClass: "fair", score: numericScore };
    }

    if (numericScore > 0) {
        return { status: "Poor", dotClass: "poor", score: numericScore };
    }

    return {
        status: "Online",
        dotClass: "connected",
        score: 0
    };
}

/**
 * How packet loss was measured, as reported by /api/network-quality
 * (`method`). ICMP packet loss and a TCP connection failure rate are
 * different measurements, so the dashboard must say which one it shows.
 */
function normalizePacketLossMethod(method) {
    return method === "icmp" || method === "tcp" ? method : null;
}

function describePacketLossMethod(method) {
    switch (normalizePacketLossMethod(method)) {
        case "icmp":
            return {
                method: "icmp",
                label: "Measured with ICMP ping",
                detail: "Packet loss measured with ICMP echo requests (ping)."
            };
        case "tcp":
            return {
                method: "tcp",
                label: "TCP connection failures, not ICMP packet loss",
                detail:
                    "Ping is unavailable on the server, so this is the share " +
                    "of failed TCP connection attempts. It is an estimate " +
                    "and not ICMP packet loss."
            };
        default:
            return { method: null, label: "", detail: "" };
    }
}

/**
 * Message for measurements that could not be obtained in a live test.
 * Empty when nothing is missing, or when nothing was measured at all
 * (the dashboard is then simply empty, not partially failed).
 */
function describeUnavailableMetrics(labels = []) {
    if (!Array.isArray(labels) || labels.length === 0) return "";

    const list =
        labels.length === 1
            ? labels[0]
            : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;

    return (
        `Could not measure ${list}. ` +
        "Shown as Unavailable; this is not a value of 0."
    );
}

function resolveDashboardDisplayState(
    metrics = {},
    {
        isOffline = false,
        isTesting = false,
        isHistoryRestored = false
    } = {}
) {
    if (isOffline) {
        return {
            download: "Unavailable",
            upload: "Unavailable",
            ping: "Unavailable",
            jitter: "Unavailable",
            packetLoss: "Unavailable",
            packetLossMethod: describePacketLossMethod(null),
            unavailableMetrics: [],
            unavailableNote: "",
            score: 0,
            metricsSubtitle: "Offline — live measurements unavailable",
            indicator: resolveConnectivityIndicator(0, {
                isOffline: true,
                isTesting
            })
        };
    }

    const score = Number.isFinite(Number(metrics.score))
        ? Math.max(0, Number(metrics.score))
        : _scoreMod.calculateConnectivityScore(metrics);

    // Only after a live measurement: not while testing, not for values
    // restored from history, and not on an empty dashboard.
    const unavailableMetrics =
        isTesting || isHistoryRestored
            ? []
            : _metricsMod.listUnavailableMetrics(metrics);
    const measuredCount = 5 - unavailableMetrics.length;
    const reportUnavailable =
        !isTesting && !isHistoryRestored && measuredCount > 0;

    return {
        unavailableMetrics: reportUnavailable ? unavailableMetrics : [],
        unavailableNote: reportUnavailable
            ? describeUnavailableMetrics(unavailableMetrics)
            : "",
        download: _metricsMod.formatMetric(metrics.download),
        upload: _metricsMod.formatMetric(metrics.upload),
        ping: _metricsMod.formatMetric(metrics.ping),
        jitter: _metricsMod.formatMetric(metrics.jitter),
        packetLoss: _metricsMod.formatMetric(metrics.packetLoss),
        // Only describe a method when there is a packet loss value to describe.
        packetLossMethod: describePacketLossMethod(
            Number.isFinite(Number(metrics.packetLoss)) &&
                metrics.packetLoss !== null
                ? metrics.packetLossMethod
                : null
        ),
        score,
        metricsSubtitle: isHistoryRestored
            ? "Last recorded measurements (run a test for live metrics)"
            : "Live performance measurements",
        indicator: resolveConnectivityIndicator(score, {
            isOffline: false,
            isTesting
        })
    };
}

    if (typeof root !== "undefined") {
        root.getBrowserConnection = getBrowserConnection;
        root.resolveNetworkType = resolveNetworkType;
        root.isDeviceOffline = isDeviceOffline;
        root.resolveConnectivityIndicator = resolveConnectivityIndicator;
        root.resolveDashboardDisplayState = resolveDashboardDisplayState;
        root.describeUnavailableMetrics = describeUnavailableMetrics;
        root.describePacketLossMethod = describePacketLossMethod;
        root.normalizePacketLossMethod = normalizePacketLossMethod;
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            getBrowserConnection,
            resolveNetworkType,
            isDeviceOffline,
            resolveConnectivityIndicator,
            resolveDashboardDisplayState,
            describeUnavailableMetrics,
            describePacketLossMethod,
            normalizePacketLossMethod
        };
    }
})(typeof globalThis !== "undefined" ? globalThis : this);

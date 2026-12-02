"""Shared validation and evaluation for configurable network alerts."""

from __future__ import annotations

import math

DEFAULT_NETWORK_THRESHOLDS = {
    "latency_ms": 100.0,
    "jitter_ms": 20.0,
    "packet_loss_percent": 2.0,
}

THRESHOLD_UNITS = {
    "latency_ms": "ms",
    "jitter_ms": "ms",
    "packet_loss_percent": "%",
}

THRESHOLD_RANGES = {
    "latency_ms": (0.0, 5000.0),
    "jitter_ms": (0.0, 1000.0),
    "packet_loss_percent": (0.0, 100.0),
}


class InvalidNetworkThresholds(ValueError):
    """Raised when a threshold payload is incomplete or outside its unit range."""


def get_default_thresholds():
    return dict(DEFAULT_NETWORK_THRESHOLDS)


def validate_network_thresholds(values):
    if not isinstance(values, dict):
        raise InvalidNetworkThresholds("Threshold configuration must be a JSON object.")

    allowed = set(DEFAULT_NETWORK_THRESHOLDS)
    unknown = set(values) - allowed
    missing = allowed - set(values)
    if unknown:
        raise InvalidNetworkThresholds(
            "Unsupported threshold(s): " + ", ".join(sorted(unknown)) + "."
        )
    if missing:
        raise InvalidNetworkThresholds(
            "Missing required threshold(s): " + ", ".join(sorted(missing)) + "."
        )

    normalized = {}
    for name, raw in values.items():
        if isinstance(raw, bool) or not isinstance(raw, (int, float)):
            raise InvalidNetworkThresholds(
                f"{name} must be a finite number measured in {THRESHOLD_UNITS[name]}."
            )
        value = float(raw)
        if not math.isfinite(value):
            raise InvalidNetworkThresholds(f"{name} must be a finite number.")
        minimum, maximum = THRESHOLD_RANGES[name]
        if not minimum <= value <= maximum:
            raise InvalidNetworkThresholds(
                f"{name} must be between {minimum:g} and {maximum:g} "
                f"{THRESHOLD_UNITS[name]}."
            )
        normalized[name] = value

    return {name: normalized[name] for name in DEFAULT_NETWORK_THRESHOLDS}


def evaluate_network_alerts(metrics, thresholds):
    """Create explanations from available measurements only; missing values never alert."""
    aliases = {
        "latency_ms": ("latency_ms", "ping_ms", "ping"),
        "jitter_ms": ("jitter_ms", "jitter"),
        "packet_loss_percent": ("packet_loss_percent", "packet_loss"),
    }
    labels = {
        "latency_ms": "Latency",
        "jitter_ms": "Jitter",
        "packet_loss_percent": "Packet loss",
    }
    alerts = []
    defaults = get_default_thresholds()

    for name, keys in aliases.items():
        # Legacy dashboard recommendations did not warn on jitter by default.
        if name == "jitter_ms" and thresholds == defaults:
            continue
        value = next((metrics.get(key) for key in keys if metrics.get(key) is not None), None)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            continue
        value = float(value)
        if not math.isfinite(value) or value <= thresholds[name]:
            continue
        unit = THRESHOLD_UNITS[name]
        alerts.append({
            "metric": name,
            "value": value,
            "threshold": thresholds[name],
            "unit": unit,
            "message": (
                f"{labels[name]} {value:g}{unit} exceeds the "
                f"{thresholds[name]:g}{unit} warning threshold."
            ),
        })
    return alerts


def classify_network_quality(metrics, thresholds):
    """Map custom thresholds to four quality levels; defaults retain legacy latency bands."""
    if thresholds == DEFAULT_NETWORK_THRESHOLDS:
        latency = metrics.get("latency_ms", metrics.get("ping_ms"))
        if latency is None:
            return None
        if latency <= 50:
            return "excellent"
        if latency <= 100:
            return "good"
        if latency <= 200:
            return "average"
        return "poor"

    severity = 0
    available = False
    keys = {
        "latency_ms": ("latency_ms", "ping_ms"),
        "jitter_ms": ("jitter_ms",),
        "packet_loss_percent": ("packet_loss_percent", "packet_loss"),
    }
    for name, metric_keys in keys.items():
        value = next((metrics.get(key) for key in metric_keys if metrics.get(key) is not None), None)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            continue
        value = float(value)
        if not math.isfinite(value):
            continue
        available = True
        threshold = thresholds[name]
        ratio = float("inf") if threshold == 0 and value > 0 else (
            value / threshold if threshold else 0.0
        )
        metric_severity = 3 if ratio > 2 else 2 if ratio > 1 else 1 if ratio > 0.5 else 0
        severity = max(severity, metric_severity)

    if not available:
        return None
    return ("excellent", "good", "fair", "poor")[severity]

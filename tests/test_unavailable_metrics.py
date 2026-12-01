"""Unavailable measurements versus real zeros in the API (issue #2).

A missing or failed measurement is stored and returned as null. A real
measured zero stays 0. The two must never be mixed up, because a zero
looks like a successful measurement.
"""

import pytest

import backend.main as main


MEASUREMENTS = (
    "download_mbps",
    "upload_mbps",
    "ping_ms",
    "jitter_ms",
    "packet_loss",
    "connectivity_score",
)


def post(client, **fields):
    response = client.post("/api/network-test", json=fields)
    return response


def history(client):
    response = client.get("/api/network-history", params={"range": "all"})
    assert response.status_code == 200
    return response.json()


def test_omitted_measurements_are_returned_as_null_not_zero(client):
    assert post(client, download_mbps=42.0, network_type="wifi").status_code == 200

    [record] = history(client)

    assert record["download_mbps"] == 42.0
    for name in ("upload_mbps", "ping_ms", "jitter_ms", "packet_loss"):
        assert record[name] is None, f"{name} must be null when not measured"


def test_explicit_null_is_stored_as_null(client):
    response = post(
        client,
        download_mbps=10.0,
        ping_ms=None,
        jitter_ms=None,
        packet_loss=None,
        connectivity_score=None,
    )
    assert response.status_code == 200

    [record] = history(client)

    assert record["ping_ms"] is None
    assert record["jitter_ms"] is None
    assert record["packet_loss"] is None
    assert record["connectivity_score"] is None


def test_real_zero_is_kept_as_zero(client):
    response = post(
        client,
        download_mbps=0.0,
        upload_mbps=0.0,
        ping_ms=0.0,
        jitter_ms=0.0,
        packet_loss=0.0,
        connectivity_score=0.0,
    )
    assert response.status_code == 200

    [record] = history(client)

    for name in MEASUREMENTS:
        assert record[name] == 0, f"{name} must stay 0"
        assert record[name] is not None


def test_missing_and_zero_stay_distinguishable_in_one_history(client):
    # Ping was not measured in the first test, measured as 0 in the second.
    assert post(client, ping_ms=None, download_mbps=30.0).status_code == 200
    assert post(client, ping_ms=0.0, download_mbps=0.0).status_code == 200
    assert post(client, ping_ms=25.0, download_mbps=80.0).status_code == 200

    records = history(client)

    assert [record["ping_ms"] for record in records] == [None, 0.0, 25.0]
    assert [record["download_mbps"] for record in records] == [30.0, 0.0, 80.0]


def test_a_record_with_nothing_measured_is_rejected_not_saved_as_zeros(client):
    response = post(client, ping_ms=None, download_mbps=None, jitter_ms=None)

    assert response.status_code == 422
    assert "At least one network measurement" in str(response.json())
    assert history(client) == []


@pytest.mark.parametrize(
    "field, value",
    [
        ("ping_ms", -1),
        ("jitter_ms", -0.5),
        ("download_mbps", -10),
        ("upload_mbps", -0.001),
        ("packet_loss", 100.5),
        ("packet_loss", -1),
        ("ping_ms", True),
        ("download_mbps", False),
        ("ping_ms", "abc"),
        ("ping_ms", ""),
    ],
)
def test_invalid_measurements_are_rejected_not_stored_as_zero(
    client, field, value
):
    response = post(client, **{field: value})

    assert response.status_code == 422
    assert history(client) == []


def test_unreachable_ping_has_no_latency_and_full_loss():
    result = main.summarize_ping("1.1.1.1", 10, [], 100.0, "icmp")

    assert result["status"] == "unreachable"
    assert result["packet_loss"] == 100.0
    for name in ("ping_ms", "min_ping_ms", "max_ping_ms", "jitter_ms"):
        assert result[name] is None


def test_measured_zero_latency_is_not_unavailable():
    result = main.summarize_ping("1.1.1.1", 4, [0.0, 0.0], 50.0, "icmp")

    assert result["ping_ms"] == 0.0
    assert result["jitter_ms"] == 0.0
    assert result["min_ping_ms"] == 0.0
    assert result["packet_loss"] == 50.0
    assert result["status"] == "excellent"


def test_single_reply_has_zero_jitter_but_real_latency():
    result = main.summarize_ping("1.1.1.1", 10, [12.5], 90.0, "icmp")

    assert result["ping_ms"] == 12.5
    assert result["jitter_ms"] == 0.0

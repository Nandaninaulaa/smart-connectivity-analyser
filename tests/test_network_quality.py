import subprocess

import pytest

import backend.main as main
from backend.main import build_ping_command, parse_ping_output


# ------------------------------------------------------------
# Sample `ping` outputs from each operating system.
# Tests use saved text, so they never need a real network.
# ------------------------------------------------------------

WINDOWS_OUTPUT = """
Pinging 1.1.1.1 with 32 bytes of data:
Reply from 1.1.1.1: bytes=32 time=12ms TTL=57
Reply from 1.1.1.1: bytes=32 time=15ms TTL=57

Ping statistics for 1.1.1.1:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
"""

LINUX_OUTPUT = """
PING 1.1.1.1 (1.1.1.1) 56(84) bytes of data.
64 bytes from 1.1.1.1: icmp_seq=1 ttl=57 time=12.4 ms
64 bytes from 1.1.1.1: icmp_seq=2 ttl=57 time=11.9 ms
64 bytes from 1.1.1.1: icmp_seq=3 ttl=57 time=13.1 ms

--- 1.1.1.1 ping statistics ---
4 packets transmitted, 3 received, 25% packet loss, time 3004ms
rtt min/avg/max/mdev = 11.9/12.4/13.1/0.5 ms
"""

MACOS_OUTPUT = """
PING 1.1.1.1 (1.1.1.1): 56 data bytes
64 bytes from 1.1.1.1: icmp_seq=0 ttl=57 time=12.345 ms
64 bytes from 1.1.1.1: icmp_seq=1 ttl=57 time=11.876 ms

--- 1.1.1.1 ping statistics ---
2 packets transmitted, 2 packets received, 0.0% packet loss
round-trip min/avg/max/stddev = 11.876/12.111/12.345/0.235 ms
"""


def test_parses_windows_output():
    ping_times, packet_loss = parse_ping_output(WINDOWS_OUTPUT)

    assert ping_times == [12.0, 15.0]
    assert packet_loss == 0.0


def test_parses_linux_output_with_decimal_times():
    ping_times, packet_loss = parse_ping_output(LINUX_OUTPUT)

    assert ping_times == [12.4, 11.9, 13.1]
    assert packet_loss == 25.0


def test_parses_macos_output_with_decimal_loss():
    ping_times, packet_loss = parse_ping_output(MACOS_OUTPUT)

    assert ping_times == [12.345, 11.876]
    assert packet_loss == 0.0


def test_ignores_linux_summary_time():
    # "time 3004ms" in the summary line is the total run time,
    # not a ping reply, so it must not be counted.
    ping_times, _ = parse_ping_output(LINUX_OUTPUT)

    assert 3004.0 not in ping_times


def test_returns_none_when_loss_line_is_missing():
    ping_times, packet_loss = parse_ping_output("")

    assert ping_times == []
    assert packet_loss is None


@pytest.mark.parametrize(
    ("output", "expected_received"),
    [
        (WINDOWS_OUTPUT, 2),
        (LINUX_OUTPUT, 3),
        (MACOS_OUTPUT, 2),
    ],
)
def test_parses_received_packet_count_from_platform_summary(output, expected_received):
    assert main.parse_received_packet_count(output) == expected_received


# ------------------------------------------------------------
# Ping command for each operating system
# ------------------------------------------------------------

def test_builds_windows_command():
    command = build_ping_command("1.1.1.1", 10, 2, "Windows")

    assert command == ["ping", "-n", "10", "-w", "2000", "1.1.1.1"]


def test_builds_linux_command():
    command = build_ping_command("1.1.1.1", 10, 2, "Linux")

    assert command == ["ping", "-c", "10", "-W", "2", "1.1.1.1"]


def test_builds_macos_command():
    command = build_ping_command("1.1.1.1", 10, 2, "Darwin")

    assert command == ["ping", "-c", "10", "-W", "2000", "1.1.1.1"]


# ------------------------------------------------------------
# /api/network-quality endpoint (ping is mocked, no network)
# ------------------------------------------------------------

def fake_ping(monkeypatch, stdout="", stderr="", error=None):
    """Replace subprocess.run so the endpoint never runs real ping."""

    def fake_run(command, **kwargs):
        if error is not None:
            raise error
        return subprocess.CompletedProcess(command, 0, stdout, stderr)

    monkeypatch.setattr(main.subprocess, "run", fake_run)


def test_endpoint_reports_linux_metrics(client, monkeypatch):
    # The bug from issue #43: this used to return
    # "unreachable" with 100% packet loss.
    fake_ping(monkeypatch, stdout=LINUX_OUTPUT)

    response = client.get("/api/network-quality")

    assert response.status_code == 200
    data = response.json()
    assert data["packets_received"] == 3
    assert data["packet_loss"] == 25.0
    assert data["ping_ms"] == 12.47
    assert data["status"] == "excellent"


def test_endpoint_reports_real_total_loss_as_unreachable(client, monkeypatch):
    # A real outage: ping ran and printed a summary with 100% loss.
    fake_ping(
        monkeypatch,
        stdout="10 packets transmitted, 0 received, 100% packet loss",
    )

    response = client.get("/api/network-quality")

    assert response.status_code == 200
    assert response.json()["status"] == "unreachable"
    assert response.json()["packet_loss"] == 100.0


def test_endpoint_reports_icmp_method(client, monkeypatch):
    fake_ping(monkeypatch, stdout=WINDOWS_OUTPUT)

    response = client.get("/api/network-quality")

    assert response.status_code == 200
    assert response.json()["method"] == "icmp"


# ------------------------------------------------------------
# TCP fallback when the ping command cannot run (issue #58).
# Hosted servers such as Render have no ping binary, so packet
# loss used to be reported as unavailable on the live demo.
# ------------------------------------------------------------

class FakeConnection:
    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def fake_tcp(monkeypatch, outcomes):
    """Replace socket.create_connection; outcomes is a list of True/False.

    True is a successful connection, False a failed one. Returns the
    list of (address, timeout) calls so tests can check the probe target.
    """
    remaining = list(outcomes)
    calls = []

    def fake_create_connection(address, timeout=None):
        calls.append((address, timeout))
        if remaining.pop(0):
            return FakeConnection()
        raise OSError("connection timed out")

    monkeypatch.setattr(main.socket, "create_connection", fake_create_connection)
    return calls


def test_endpoint_falls_back_to_tcp_when_ping_is_missing(client, monkeypatch):
    fake_ping(monkeypatch, error=FileNotFoundError("ping"))
    calls = fake_tcp(monkeypatch, [True] * 8 + [False] * 2)

    response = client.get("/api/network-quality")

    assert response.status_code == 200
    data = response.json()
    assert data["method"] == "tcp"
    assert data["packets_sent"] == 10
    assert data["packets_received"] == 8
    assert data["packet_loss"] == 20.0
    assert data["ping_ms"] is not None
    assert data["jitter_ms"] is not None
    assert len(data["samples"]) == 8
    assert len(calls) == 10
    assert calls[0][0] == ("1.1.1.1", main.TCP_PROBE_PORT)


def test_endpoint_falls_back_to_tcp_when_ping_cannot_run(client, monkeypatch):
    fake_ping(monkeypatch, stderr="ping: socket: Operation not permitted")
    fake_tcp(monkeypatch, [True] * 10)

    response = client.get("/api/network-quality")

    assert response.status_code == 200
    assert response.json()["method"] == "tcp"
    assert response.json()["packet_loss"] == 0.0


def test_endpoint_returns_503_when_ping_is_missing_and_tcp_fails(
    client, monkeypatch
):
    # Every probe failing could mean an outage or blocked outbound
    # traffic, so no made-up 100% loss is reported.
    fake_ping(monkeypatch, error=FileNotFoundError("ping"))
    fake_tcp(monkeypatch, [False] * 10)

    response = client.get("/api/network-quality")

    assert response.status_code == 503
    detail = response.json()["detail"]
    assert "not available" in detail
    assert "TCP" in detail


def test_endpoint_returns_503_when_ping_cannot_run_and_tcp_fails(
    client, monkeypatch
):
    fake_ping(monkeypatch, stderr="ping: socket: Operation not permitted")
    fake_tcp(monkeypatch, [False] * 10)

    response = client.get("/api/network-quality")

    assert response.status_code == 503
    assert "Operation not permitted" in response.json()["detail"]


def test_tcp_fallback_works_for_diagnostic_profiles(client, monkeypatch):
    fake_ping(monkeypatch, error=FileNotFoundError("ping"))
    fake_tcp(monkeypatch, [True, False, True, True])

    response = client.get("/api/network-quality", params={"profile": "quick"})

    assert response.status_code == 200
    data = response.json()
    assert data["method"] == "tcp"
    assert data["packet_loss"] == 25.0
    assert data["checks"]["packet_loss"] == {"status": "ok"}
    assert data["result_status"] == "complete"


def test_ping_timeout_does_not_fall_back(client, monkeypatch):
    # A timeout means ping ran but the network is slow; keep the 504.
    fake_ping(
        monkeypatch,
        error=subprocess.TimeoutExpired(cmd="ping", timeout=30),
    )
    calls = fake_tcp(monkeypatch, [True] * 10)

    response = client.get("/api/network-quality")

    assert response.status_code == 504
    assert calls == []


def test_protocol_endpoint_is_independent_of_ping(client, monkeypatch):
    expected = {
        "connected": True,
        "ipv4": {"status": "available", "reason": None},
        "ipv6": {"status": "unavailable", "reason": "timeout"},
    }
    monkeypatch.setattr(main, "detect_network_protocols", lambda: expected)

    response = client.get("/api/network-protocols")

    assert response.status_code == 200
    assert response.json() == expected


def test_network_quality_response_keeps_legacy_fields(client, monkeypatch):
    fake_ping(monkeypatch, stdout=LINUX_OUTPUT)

    response = client.get("/api/network-quality")
    data = response.json()

    assert response.status_code == 200
    assert {
        "target",
        "packets_sent",
        "packets_received",
        "packet_loss",
        "ping_ms",
        "jitter_ms",
        "status",
    }.issubset(data)



def test_alert_threshold_defaults_preserve_existing_values(client):
    response = client.get("/api/alert-thresholds")

    assert response.status_code == 200
    data = response.json()
    assert data["thresholds"] == {
        "latency_ms": 100.0,
        "jitter_ms": 20.0,
        "packet_loss_percent": 2.0,
    }
    assert data["units"] == {
        "latency_ms": "ms",
        "jitter_ms": "ms",
        "packet_loss_percent": "%",
    }


def test_custom_thresholds_are_persisted_across_database_reinitialization(client):
    values = {
        "latency_ms": 75,
        "jitter_ms": 12.5,
        "packet_loss_percent": 1.5,
    }
    update = client.put("/api/alert-thresholds", json=values)
    assert update.status_code == 200

    # Simulate application startup against the same configured SQLite database.
    main.initialize_database()
    response = client.get("/api/alert-thresholds")

    assert response.status_code == 200
    assert response.json()["thresholds"] == values

    reset = client.post("/api/alert-thresholds/reset")
    assert reset.status_code == 200
    assert reset.json()["thresholds"] == {
        "latency_ms": 100.0,
        "jitter_ms": 20.0,
        "packet_loss_percent": 2.0,
    }


@pytest.mark.parametrize(
    "payload",
    [
        {"latency_ms": "", "jitter_ms": 20, "packet_loss_percent": 2},
        {"latency_ms": 100, "jitter_ms": 20},
        {"latency_ms": 5001, "jitter_ms": 20, "packet_loss_percent": 2},
        {"latency_ms": 100, "jitter_ms": 20, "packet_loss_percent": 101},
        {"latency_ms": True, "jitter_ms": 20, "packet_loss_percent": 2},
        {"latency_ms": 100, "jitter_ms": 20, "packet_loss_percent": 2, "unknown": 1},
    ],
)
def test_alert_thresholds_reject_invalid_values(client, payload):
    response = client.put("/api/alert-thresholds", json=payload)

    assert response.status_code == 422
    assert response.json()["detail"]


def test_custom_thresholds_drive_alerts_and_keep_four_level_status(client, monkeypatch):
    fake_ping(monkeypatch, stdout=LINUX_OUTPUT)
    update = client.put(
        "/api/alert-thresholds",
        json={
            "latency_ms": 10,
            "jitter_ms": 1000,
            "packet_loss_percent": 100,
        },
    )
    assert update.status_code == 200

    data = client.get("/api/network-quality").json()

    # 12.47 ms is above the custom 10 ms warning but below twice that limit.
    assert data["status"] == "average"
    assert [alert["metric"] for alert in data["alerts"]] == ["latency_ms"]
    assert "10ms warning threshold" in data["alerts"][0]["message"]


def test_missing_measurements_do_not_create_threshold_alerts(client, monkeypatch):
    fake_ping(
        monkeypatch,
        stdout="10 packets transmitted, 0 received, 100% packet loss",
    )

    data = client.get("/api/network-quality").json()

    assert data["status"] == "unreachable"
    assert data["ping_ms"] is None
    assert data["jitter_ms"] is None
    assert data["alerts"] == []

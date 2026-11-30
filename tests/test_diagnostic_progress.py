import asyncio
import json

import pytest
from fastapi import HTTPException

import backend.main as main


class ConnectedRequest:
    async def is_disconnected(self):
        return False


class DisconnectedRequest:
    async def is_disconnected(self):
        return True


def decode_events(chunks):
    events = []
    for chunk in chunks:
        if not chunk.startswith("event: "):
            continue
        name, payload = chunk.split("\n", 1)
        events.append((name.removeprefix("event: "), json.loads(payload.removeprefix("data: ").strip())))
    return events


def collect_stream(request, profile_id=None):
    async def collect():
        return [
            chunk async for chunk in main.diagnostic_progress_events(request, profile_id)
        ]

    return asyncio.run(collect())


def test_stream_emits_progress_and_preserves_the_existing_result(monkeypatch):
    expected = {
        "target": "1.1.1.1",
        "packets_sent": 4,
        "packets_received": 4,
        "packet_loss": 0.0,
        "ping_ms": 10.5,
        "jitter_ms": 1.0,
        "status": "excellent",
    }

    async def fake_measure(packet_count):
        assert packet_count == 4  # Quick profile's real configured packet count.
        return expected

    monkeypatch.setattr(main, "measure_ping_async", fake_measure)
    chunks = collect_stream(ConnectedRequest(), "quick")
    events = decode_events(chunks)

    assert events[0] == ("progress", {
        "stage": "ping",
        "status": "started",
        "completed": [],
    })
    assert events[1] == ("progress", {
        "stage": "ping",
        "status": "completed",
        "completed": ["ping"],
    })
    result = next(payload for name, payload in events if name == "result")
    assert result["profile"] == "quick"
    assert result["ping_ms"] == expected["ping_ms"]
    assert result["checks"]["ping"]["status"] == "ok"
    assert events[-1] == ("done", {"status": "completed"})


def test_stream_sends_a_failure_event_without_fabricating_a_result(monkeypatch):
    async def failed_measure(_packet_count):
        raise HTTPException(status_code=503, detail="Ping command unavailable.")

    monkeypatch.setattr(main, "measure_ping_async", failed_measure)
    events = decode_events(collect_stream(ConnectedRequest()))

    assert ("progress", {
        "stage": "ping",
        "status": "started",
        "completed": [],
    }) in events
    assert ("progress", {
        "stage": "ping",
        "status": "failed",
        "completed": [],
    }) in events
    assert ("failure", {
        "status_code": 503,
        "detail": "Ping command unavailable.",
    }) in events
    assert not any(name == "result" for name, _ in events)
    assert events[-1] == ("done", {"status": "failed"})


def test_disconnected_client_cancels_the_active_diagnostic(monkeypatch):
    started = asyncio.Event()
    cancelled = asyncio.Event()

    async def slow_measure(_packet_count):
        started.set()
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.set()

    monkeypatch.setattr(main, "measure_ping_async", slow_measure)
    chunks = collect_stream(DisconnectedRequest())

    assert any("status" in chunk and "started" in chunk for chunk in chunks)
    assert started.is_set()
    assert cancelled.is_set()
    assert not any("event: result" in chunk for chunk in chunks)


def test_cancelling_async_ping_kills_and_reaps_the_child_process(monkeypatch):
    started = asyncio.Event()

    class FakeProcess:
        returncode = None

        async def communicate(self):
            started.set()
            await asyncio.Event().wait()

        def kill(self):
            self.returncode = -9

        async def wait(self):
            return self.returncode

    process = FakeProcess()

    async def fake_create_subprocess_exec(*_args, **_kwargs):
        return process

    monkeypatch.setattr(main, "build_ping_command", lambda *_args: ["ping", "1.1.1.1"])
    monkeypatch.setattr(main.asyncio, "create_subprocess_exec", fake_create_subprocess_exec)

    async def run_and_cancel():
        task = asyncio.create_task(main.measure_ping_async(4))
        await started.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(run_and_cancel())
    assert process.returncode == -9


def test_build_ping_result_preserves_the_existing_icmp_response_contract():
    result = main.build_ping_result(
        "1.1.1.1",
        2,
        "64 bytes from 1.1.1.1: time=10.0 ms\n"
        "2 packets transmitted, 2 received, 0% packet loss",
    )

    assert result["method"] == "icmp"
    assert result["packets_received"] == 2
    assert result["ping_ms"] == 10.0


def test_async_ping_falls_back_to_tcp_when_ping_binary_is_unavailable(monkeypatch):
    async def missing_ping(*_args, **_kwargs):
        raise FileNotFoundError("ping")

    async def fake_tcp_probes(target, packet_count, timeout_seconds, port=main.TCP_PROBE_PORT):
        assert target == "1.1.1.1"
        assert packet_count == 2
        assert timeout_seconds == 2
        assert port == main.TCP_PROBE_PORT
        return [10.0, 12.0]

    monkeypatch.setattr(main.asyncio, "create_subprocess_exec", missing_ping)
    monkeypatch.setattr(main, "measure_tcp_probes_async", fake_tcp_probes)

    result = asyncio.run(main.measure_ping_async(2))

    assert result["method"] == "tcp"
    assert result["packets_received"] == 2
    assert result["packet_loss"] == 0.0
    assert result["ping_ms"] == 11.0


def test_stream_route_keeps_the_event_stream_content_type(client, monkeypatch):
    async def fake_measure(_packet_count):
        return {
            "target": "1.1.1.1",
            "packets_sent": 10,
            "packets_received": 10,
            "packet_loss": 0.0,
            "ping_ms": 12.0,
            "jitter_ms": 1.0,
            "status": "excellent",
        }

    monkeypatch.setattr(main, "measure_ping_async", fake_measure)
    response = client.get("/api/network-quality/stream")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "event: progress" in response.text
    assert "event: result" in response.text
    assert "event: done" in response.text


def test_stream_rejects_an_unknown_profile_before_opening(client):
    response = client.get("/api/network-quality/stream?profile=not-a-profile")

    assert response.status_code == 400
    assert "Unknown diagnostic profile" in response.json()["detail"]["error"]


def test_stream_forwards_selected_interface_to_async_ping(client, monkeypatch):
    seen = {}

    monkeypatch.setattr(main, "validate_network_interface", lambda iface=None: iface or "auto")

    async def fake_measure(packet_count, interface=None):
        seen["packet_count"] = packet_count
        seen["interface"] = interface
        return {
            "target": "1.1.1.1",
            "packets_sent": packet_count,
            "packets_received": packet_count,
            "packet_loss": 0.0,
            "ping_ms": 14.0,
            "jitter_ms": 1.0,
            "status": "excellent",
        }

    monkeypatch.setattr(main, "measure_ping_async", fake_measure)
    response = client.get("/api/network-quality/stream?profile=quick&interface=en0")

    assert response.status_code == 200
    assert seen == {"packet_count": 4, "interface": "en0"}
    assert "event: result" in response.text


def test_stream_rejects_unavailable_interface_before_opening(client, monkeypatch):
    monkeypatch.setattr(
        main,
        "discover_network_interfaces",
        lambda: {
            "supported": True,
            "interfaces": [
                {"id": "auto", "name": "Automatic (System default)", "status": "active", "is_default": True},
                {"id": "en0", "name": "en0", "status": "connected", "is_default": False},
            ],
            "selected": "auto",
        },
    )

    response = client.get("/api/network-quality/stream?interface=en99")

    assert response.status_code == 400
    assert "no longer available" in response.json()["detail"]


def test_async_ping_rejects_tcp_fallback_when_interface_is_selected(monkeypatch):
    monkeypatch.setattr(main, "validate_network_interface", lambda iface=None: iface or "auto")
    monkeypatch.setattr(main.platform, "system", lambda: "Darwin")

    async def missing_ping(*_args, **_kwargs):
        raise FileNotFoundError("ping")

    monkeypatch.setattr(main.asyncio, "create_subprocess_exec", missing_ping)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(main.measure_ping_async(2, interface="en0"))

    assert exc_info.value.status_code == 503
    assert "selected-interface" in exc_info.value.detail

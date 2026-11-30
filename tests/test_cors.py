from fastapi.testclient import TestClient

import backend.main as main


def test_untrusted_origin_is_not_allowed(client):
    response = client.get(
        "/api/health/live",
        headers={"Origin": "https://attacker.example"},
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") != "https://attacker.example"
    assert response.headers.get("access-control-allow-credentials") != "true"


def test_localhost_origin_is_allowed_without_credentials(client):
    response = client.get(
        "/api/health/live",
        headers={"Origin": "http://localhost:8000"},
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:8000"
    assert response.headers.get("access-control-allow-credentials") != "true"


def test_untrusted_origin_cannot_preflight_destructive_request(client):
    response = client.options(
        "/api/network-history",
        headers={
            "Origin": "https://attacker.example",
            "Access-Control-Request-Method": "DELETE",
        },
    )

    assert response.status_code == 400
    assert response.headers.get("access-control-allow-origin") != "https://attacker.example"
    assert response.headers.get("access-control-allow-credentials") != "true"

import base64
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from fastapi.testclient import TestClient

from app.core.security import decrypt_secret, encrypt_secret, verify_supabase_jwt
from app.main import app

client = TestClient(app)


def test_health_endpoint():
    resp = client.get("/v1/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert "supabase_configured" in body


def test_protected_routes_require_auth():
    assert client.get("/v1/me").status_code == 401
    assert client.get("/v1/households/current").status_code == 401


def test_protected_routes_reject_invalid_token():
    resp = client.get("/v1/me", headers={"Authorization": "Bearer invalid.jwt.token"})
    assert resp.status_code == 401


def test_verify_supabase_jwt_valid_token():
    secret = "test-jwt-secret-for-unit-tests-only"
    token = jwt.encode(
        {
            "sub": "11111111-1111-1111-1111-111111111111",
            "email": "parent@example.ca",
            "role": "authenticated",
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        secret,
        algorithm="HS256",
    )
    user = verify_supabase_jwt(token, secret=secret)
    assert user.user_id == "11111111-1111-1111-1111-111111111111"
    assert user.email == "parent@example.ca"


def test_aes256_token_encryption_roundtrip():
    key = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode("utf-8")
    raw_oauth_token = "ya29.a0AfH6SMC_example_gmail_refresh_token"
    encrypted = encrypt_secret(raw_oauth_token, key_b64=key)
    assert encrypted != raw_oauth_token
    assert decrypt_secret(encrypted, key_b64=key) == raw_oauth_token

"""``/me`` ohne DB: Profilkopf mit E-Mail (U.8)."""

import httpx
import pytest

pytestmark = pytest.mark.anyio


async def test_me_returns_email(client: httpx.AsyncClient, as_role) -> None:
    user = as_role("editor")

    r = await client.get("/api/v1/me")
    assert r.status_code == 200
    assert r.json() == {
        "oidc_sub": str(user.oidc_sub),
        "display_name": "test-editor",
        "email": "editor@example.com",
        "role": "editor",
    }


async def test_me_without_email(client: httpx.AsyncClient, as_role) -> None:
    user = as_role("pending")
    user.email = None

    r = await client.get("/api/v1/me")
    assert r.status_code == 200
    assert r.json()["email"] is None

"""Gemeinsame Fixtures für die Smoke-Tests (ohne Datenbank, ohne Netz).

Die App wird über ``httpx.ASGITransport`` angesprochen. Dabei läuft der
``lifespan`` nicht, also auch keine Alembic-Migration.
"""

import ipaddress
import os
import uuid
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any

# Pflichtwerte der Settings vor dem App-Import setzen (es gibt keine Code-Defaults).
os.environ.setdefault("OIDC_AUTHORITY", "https://idp.example.com/realms/test")
os.environ.setdefault("OIDC_CLIENT_ID", "test-client")
os.environ.setdefault("DB_PASSWORD", "test")

import httpx  # noqa: E402
import pytest  # noqa: E402

from app.auth.dependencies import get_current_user  # noqa: E402
from app.database import get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.user import AppUser  # noqa: E402
from app.services import image_download  # noqa: E402
from app.services import images as image_service  # noqa: E402

ROLES = ("pending", "readonly", "editor", "admin")


class FakeResult:
    def scalar(self) -> int:
        return 1


class FakeSession:
    """Ersatz für ``AsyncSession``: beantwortet nur ``execute`` mit einem Dummy."""

    def __init__(self) -> None:
        self.executed: list[Any] = []

    async def execute(self, statement: Any, *args: Any, **kwargs: Any) -> FakeResult:
        self.executed.append(statement)
        return FakeResult()


def make_user(role: str) -> AppUser:
    return AppUser(
        oidc_sub=uuid.uuid4(),
        display_name=f"test-{role}",
        email=f"{role}@example.com",
        role=role,
        settings=None,
    )


@pytest.fixture(autouse=True)
def _isolated_upload_dir(
    tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> Path:
    """Kein Test schreibt ins echte ``UPLOAD_DIR`` (Vorgabe ``/app/uploads``).

    Unter Windows legt ``mkdir`` ``C:\\app\\uploads`` stillschweigend an, in der CI (Linux,
    ohne Schreibrecht auf ``/app``) scheitert der Test (W.78). Tests, die das Verzeichnis
    prüfen, setzen ``image_service.UPLOAD_DIR`` weiterhin selbst.
    """
    uploads = tmp_path_factory.mktemp("uploads")
    monkeypatch.setattr(image_service, "UPLOAD_DIR", uploads)
    return uploads


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
def fake_session() -> FakeSession:
    return FakeSession()


@pytest.fixture
def override_db(fake_session: FakeSession) -> AsyncIterator[FakeSession]:
    async def _get_db() -> AsyncIterator[FakeSession]:
        yield fake_session

    app.dependency_overrides[get_db] = _get_db
    yield fake_session
    app.dependency_overrides.pop(get_db, None)


@pytest.fixture
def as_role(override_db: FakeSession) -> AsyncIterator[Callable[[str], AppUser]]:
    """Setzt den angemeldeten User auf die gegebene Rolle (überschreibt ``get_current_user``)."""

    def _set(role: str) -> AppUser:
        user = make_user(role)
        app.dependency_overrides[get_current_user] = lambda: user
        return user

    yield _set
    app.dependency_overrides.pop(get_current_user, None)


# --- Abruf fremder URLs ohne Netz (``services/image_download``) ---------------

PUBLIC_IP = "93.184.215.14"
HOSTS = {"bilder.example": [PUBLIC_IP], "cdn.example": ["2606:2800:21f:cb07::1"]}


@pytest.fixture
def resolve(monkeypatch: pytest.MonkeyPatch) -> dict[str, list[str]]:
    """Feste Namensauflösung; IP-Literale lösen auf sich selbst auf (wie ``getaddrinfo``)."""
    table = dict(HOSTS)

    async def _fake(host: str, _port: int) -> list[str]:
        try:
            return [str(ipaddress.ip_address(host.strip("[]")))]
        except ValueError:
            pass
        if host not in table:
            raise OSError("Name or service not known")
        return table[host]

    monkeypatch.setattr(image_download, "_resolve", _fake)
    return table


@pytest.fixture
def serve(monkeypatch: pytest.MonkeyPatch) -> Callable[..., list[httpx.Request]]:
    """Setzt den HTTP-Handler (``httpx.MockTransport``); liefert die Liste der gesendeten
    Anfragen."""

    def _set(handler: Callable[[httpx.Request], httpx.Response]) -> list[httpx.Request]:
        seen: list[httpx.Request] = []

        def _record(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            return handler(request)

        transport = httpx.MockTransport(_record)
        monkeypatch.setattr(
            image_download,
            "_download_client",
            lambda: httpx.AsyncClient(transport=transport, follow_redirects=False),
        )
        return seen

    return _set


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c

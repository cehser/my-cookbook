"""Rollenwechsel ``PUT /v1/admin/users/{id}/role``: Der letzte Admin bleibt Admin."""

import asyncio

import httpx
import pytest
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.user import AppUser

pytestmark = pytest.mark.anyio

LAST_ADMIN = "Mindestens ein Nutzer muss die Rolle „Verwalten“ behalten."


@pytest.fixture
async def no_other_admins(db_session: AsyncSession) -> None:
    """Admins anderer Tests herabstufen, damit die Zahl der Admins feststeht."""
    await db_session.execute(update(AppUser).where(AppUser.role == "admin").values(role="editor"))
    await db_session.commit()


async def _admin_count(db_session: AsyncSession) -> int:
    result = await db_session.execute(
        select(func.count()).select_from(AppUser).where(AppUser.role == "admin")
    )
    count = result.scalar_one()
    await db_session.commit()
    return count


async def _set_role(client: httpx.AsyncClient, user: AppUser, role: str) -> httpx.Response:
    return await client.put(f"/api/v1/admin/users/{user.oidc_sub}/role", json={"role": role})


async def test_last_admin_cannot_demote_self(
    db_client: httpx.AsyncClient, as_db_user, no_other_admins, db_session: AsyncSession
) -> None:
    admin = await as_db_user("admin")

    r = await _set_role(db_client, admin, "editor")

    assert r.status_code == 409
    assert r.json()["detail"] == LAST_ADMIN
    assert await _admin_count(db_session) == 1
    # Gleiche Rolle bleibt erlaubt
    assert (await _set_role(db_client, admin, "admin")).status_code == 200


async def test_last_admin_cannot_be_demoted_by_other(
    db_client: httpx.AsyncClient, as_db_user, no_other_admins, db_session: AsyncSession
) -> None:
    target = await as_db_user("admin")
    other = await as_db_user("admin")
    # Der zweite Admin stuft sich selbst herab (nicht der letzte: 200) ...
    assert (await _set_role(db_client, other, "editor")).status_code == 200
    # ... und versucht danach (Rolle im Override noch admin) den letzten herabzustufen
    r = await _set_role(db_client, target, "readonly")

    assert r.status_code == 409
    assert r.json()["detail"] == LAST_ADMIN
    assert await _admin_count(db_session) == 1


async def test_admin_demotes_other_admin(
    db_client: httpx.AsyncClient, as_db_user, no_other_admins, db_session: AsyncSession
) -> None:
    target = await as_db_user("admin")
    await as_db_user("admin")

    r = await _set_role(db_client, target, "editor")

    assert r.status_code == 200
    assert r.json()["role"] == "editor"
    assert await _admin_count(db_session) == 1


async def _waiting_on_locks(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        result = await conn.execute(
            text(
                "SELECT count(*) FROM pg_stat_activity "
                "WHERE datname = current_database() AND wait_event_type = 'Lock'"
            )
        )
        return result.scalar_one()


async def test_mutual_demotion_leaves_one_admin(
    db_client: httpx.AsyncClient,
    as_db_user,
    no_other_admins,
    db_session: AsyncSession,
    db_engine: AsyncEngine,
) -> None:
    a = await as_db_user("admin")
    b = await as_db_user("admin")

    # Eine dritte Verbindung hält die Admin-Zeilen, bis beide Anfragen an der Sperre warten:
    # So laufen sie sicher gleichzeitig, nicht zufällig nacheinander. Ohne die Sperre in der
    # Route warteten beide am UPDATE und kämen danach beide durch.
    async with db_engine.connect() as holder:
        tx = await holder.begin()
        await holder.execute(
            select(AppUser.oidc_sub).where(AppUser.role == "admin").with_for_update()
        )
        requests = asyncio.gather(
            _set_role(db_client, b, "editor"), _set_role(db_client, a, "editor")
        )
        try:
            async with asyncio.timeout(10):
                while await _waiting_on_locks(db_engine) < 2:
                    await asyncio.sleep(0.05)
        finally:
            await tx.rollback()
        results = await requests

    assert sorted(r.status_code for r in results) == [200, 409]
    assert await _admin_count(db_session) == 1

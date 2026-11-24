"""Gemeinsame Helfer der DB-Tests."""

import io

from PIL import Image
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine


def png() -> bytes:
    """Kleines gültiges PNG (40 × 30)."""
    buf = io.BytesIO()
    Image.new("RGB", (40, 30), (200, 80, 40)).save(buf, "PNG")
    return buf.getvalue()


async def waiting_on_locks(engine: AsyncEngine) -> int:
    """Anzahl der Verbindungen, die in dieser DB auf einen Lock warten."""
    async with engine.connect() as conn:
        result = await conn.execute(
            text(
                "SELECT count(*) FROM pg_stat_activity "
                "WHERE datname = current_database() AND wait_event_type = 'Lock'"
            )
        )
        return result.scalar_one()

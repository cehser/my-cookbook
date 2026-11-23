"""Migrationen importieren keinen App-Code (ohne DB).

Ein Import aus ``app`` bindet eine Revision an den aktuellen Stand des Moduls: Wird es
umbenannt oder verschoben, laden die Revisionen nicht mehr und das Backend startet nicht.
"""

import ast
from pathlib import Path

import pytest

VERSIONS = Path(__file__).resolve().parents[1] / "alembic" / "versions"


def _imported_modules(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    modules: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            modules.add(node.module)
    return modules


@pytest.mark.parametrize("path", sorted(VERSIONS.glob("*.py")), ids=lambda p: p.stem)
def test_migration_does_not_import_app(path: Path) -> None:
    imported = _imported_modules(path)
    assert not {m for m in imported if m == "app" or m.startswith("app.")}, path.name

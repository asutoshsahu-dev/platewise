#!/usr/bin/env python3
"""Safe SQLite backup + restore verification drill (operates strictly on temp copies)."""

from __future__ import annotations

import sqlite3
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.database import create_db_engine, init_db  # noqa: E402


def table_counts(db_path: Path) -> dict[str, int]:
    con = sqlite3.connect(db_path)
    try:
        tables = [
            r[0]
            for r in con.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            ).fetchall()
        ]
        return {t: int(con.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]) for t in tables}
    finally:
        con.close()


def main() -> int:
    with tempfile.TemporaryDirectory(prefix="pw_backup_drill_") as tmp:
        tmp_dir = Path(tmp)
        src = tmp_dir / "source.db"
        bak = tmp_dir / "backup.db"
        restored = tmp_dir / "restored.db"

        # Initialize schema-current DB using PlateWise init_db
        eng = create_db_engine(f"sqlite:///{src.as_posix()}")
        init_db(eng)
        eng.dispose()

        # Online hot backup via SQLite backup API
        src_con = sqlite3.connect(src)
        bak_con = sqlite3.connect(bak)
        try:
            src_con.backup(bak_con)
        finally:
            bak_con.close()
            src_con.close()

        # Restore into fresh DB file
        bak_con = sqlite3.connect(bak)
        res_con = sqlite3.connect(restored)
        try:
            bak_con.backup(res_con)
            integrity = res_con.execute("PRAGMA integrity_check").fetchone()[0]
        finally:
            res_con.close()
            bak_con.close()

        src_counts = table_counts(src)
        res_counts = table_counts(restored)
        assert integrity == "ok", f"Integrity check failed: {integrity}"
        assert src_counts == res_counts, f"Mismatch: {src_counts} != {res_counts}"
        print(
            f"BACKUP_RESTORE_DRILL_OK tables={len(res_counts)} integrity={integrity} "
            f"backup_bytes={bak.stat().st_size}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

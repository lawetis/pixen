import json
import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from platformdirs import user_data_path

from .schemas import Config, Document, Error, Suggestion


class Store:
    def __init__(self, home=None):
        self.dir = Path(
            home or os.getenv("PIXEN_HOME") or user_data_path("Pixen", appauthor=False)
        )
        self.dir.mkdir(exist_ok=True, parents=True, mode=0o700)
        self.path = self.dir / "context.sqlite3"
        with self.connect() as con:
            con.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY, value TEXT);
                CREATE TABLE IF NOT EXISTS images(
                    id TEXT PRIMARY KEY, scope TEXT, created REAL, expires REAL,
                    document TEXT, original BLOB, thumb BLOB, bytes INTEGER
                );
                CREATE TABLE IF NOT EXISTS answers(
                    image_id TEXT REFERENCES images(id) ON DELETE CASCADE,
                    query_hash TEXT, result TEXT, PRIMARY KEY (image_id,query_hash)
                );
                CREATE INDEX IF NOT EXISTS expiry ON images(expires);
            """)

    @contextmanager
    def connect(self):
        con = sqlite3.connect(self.path, timeout=6)
        con.execute("PRAGMA foreign_keys=ON")
        try:
            with con:
                yield con
        finally:
            con.close()

    def config(self):
        with self.connect() as con:
            row = con.execute("SELECT value FROM config WHERE id=1").fetchone()
            return Config.model_validate_json(row[0]) if row else Config()

    def configure(self, cfg: Config):
        with self.connect() as con:
            con.execute(
                "INSERT OR REPLACE INTO config VALUES (1,?)", (cfg.model_dump_json(),)
            )
            con.execute(
                "UPDATE images SET expires=min(expires,created+?)",
                (cfg.ttl_hours * 3600,),
            )
            self.prune(con, cfg)

    def prune(self, con, cfg):
        con.execute("DELETE FROM images WHERE expires<=?", (time.time(),))
        con.execute(
            """DELETE FROM images WHERE id IN (
          SELECT id FROM (SELECT id,sum(bytes) OVER(ORDER BY created DESC,id) AS acc FROM images)
          WHERE acc>?)""",
            (cfg.cache_mib * 1024**2,),
        )

    def save(self, doc, scope, raw, thumb, cfg):
        value = doc.model_dump_json()
        length = len(raw) + len(thumb) + len(value.encode())
        if length > cfg.cache_mib * 1024**2:
            raise Error("IMAGE_TOO_LARGE", "图片大于缓存上限，请在设置中增加容量")
        with self.connect() as con:
            con.execute(
                "INSERT OR REPLACE INTO images VALUES(?,?,?,?,?,?,?,?)",
                (
                    doc.image_id,
                    scope,
                    doc.created_at,
                    doc.expires_at,
                    value,
                    raw,
                    thumb,
                    length,
                ),
            )
            self.prune(con, cfg)

    def get(self, key, scopes=None, field="document"):
        if field not in ("document", "original", "thumb"):
            raise ValueError(field)
        with self.connect() as con:
            row = con.execute(
                f"SELECT scope,expires,{field} FROM images WHERE id=?", (key,)
            ).fetchone()
            if row and row[1] <= time.time():
                con.execute(
                    "DELETE FROM images WHERE id=? AND expires<=?", (key, time.time())
                )
                row = None
        if not row or scopes is not None and row[0] not in scopes:
            raise Error("IMAGE_EXPIRED", "图片不可用或已过期，请重新导入")
        if field == "document":
            return Document.model_validate_json(row[2]).model_copy(
                update={"expires_at": row[1]}
            )
        return row[2]

    def answer(self, key, query_hash):
        with self.connect() as con:
            row = con.execute(
                "SELECT result FROM answers WHERE image_id=? AND query_hash=?",
                (key, query_hash),
            ).fetchone()
            return Suggestion.model_validate_json(row[0]) if row else None

    def save_answer(self, key, query_hash, value, cfg):
        payload = value.model_dump_json()
        length = len(payload.encode()) + len(query_hash)
        with self.connect() as con:
            con.execute("BEGIN IMMEDIATE")
            size = con.execute(
                "SELECT bytes FROM images WHERE id=? AND expires>?", (key, time.time())
            ).fetchone()
            if not size or size[0] + length > cfg.cache_mib * 1024**2:
                return
            cursor = con.execute(
                "INSERT OR IGNORE INTO answers VALUES(?,?,?)",
                (key, query_hash, payload),
            )
            if cursor.rowcount:
                con.execute("UPDATE images SET bytes=bytes+? WHERE id=?", (length, key))
                self.prune(con, cfg)

    def history(self, search="", limit=None):
        result = []
        with self.connect() as con:
            con.execute("DELETE FROM images WHERE expires<=?", (time.time(),))
            # Recents need just a few rows; avoid decoding every OCR document.
            sql = "SELECT document,expires FROM images ORDER BY created DESC, id"
            for value, expiry in con.execute(
                sql + " LIMIT ?", (limit if limit and not search else -1,)
            ):
                data = json.loads(value)
                regions = data.pop("regions")
                if (
                    search.casefold()
                    in (
                        data["name"] + " " + " ".join(r["text"] for r in regions)
                    ).casefold()
                ):
                    result.append(
                        dict(**{**data, "expires_at": expiry}, count=len(regions))
                    )
                    if limit and len(result) == limit:
                        break
        return result

    def delete(self, key=None):
        with self.connect() as con:
            con.execute("DELETE FROM images WHERE ? IS NULL OR id=?", (key, key))
            con.commit()
            con.execute("PRAGMA wal_checkpoint(PASSIVE)")

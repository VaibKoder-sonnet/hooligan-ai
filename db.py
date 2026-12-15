"""История переписок в SQLite."""
import json
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import List, Optional

SCHEMA = """
CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    images TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, id);
"""

DEFAULT_TITLE = "Новый чат"


def _now() -> int:
    return int(time.time() * 1000)


class DB:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys=ON")
        try:
            self.conn.execute("PRAGMA journal_mode=WAL")
        except sqlite3.DatabaseError:  # некоторые файловые системы не умеют WAL
            pass
        self.lock = threading.Lock()
        with self.lock:
            self.conn.executescript(SCHEMA)
            self.conn.commit()

    # ---------- чаты ----------
    def list_chats(self) -> List[dict]:
        with self.lock:
            rows = self.conn.execute(
                "SELECT id, title, updated_at FROM chats ORDER BY updated_at DESC"
            ).fetchall()
        return [dict(r) for r in rows]

    def create_chat(self, title: str = DEFAULT_TITLE) -> dict:
        cid, now = uuid.uuid4().hex[:12], _now()
        with self.lock:
            self.conn.execute(
                "INSERT INTO chats(id, title, created_at, updated_at) VALUES (?,?,?,?)",
                (cid, title, now, now),
            )
            self.conn.commit()
        return {"id": cid, "title": title, "updated_at": now}

    def get_chat(self, cid: str) -> Optional[dict]:
        with self.lock:
            r = self.conn.execute(
                "SELECT id, title, updated_at FROM chats WHERE id=?", (cid,)
            ).fetchone()
        return dict(r) if r else None

    def set_title(self, cid: str, title: str) -> None:
        with self.lock:
            self.conn.execute("UPDATE chats SET title=? WHERE id=?", (title, cid))
            self.conn.commit()

    def delete_chat(self, cid: str) -> bool:
        with self.lock:
            cur = self.conn.execute("DELETE FROM chats WHERE id=?", (cid,))
            self.conn.commit()
            return cur.rowcount > 0

    def delete_all(self) -> None:
        with self.lock:
            self.conn.execute("DELETE FROM chats")
            self.conn.commit()

    # ---------- сообщения ----------
    def get_messages(self, cid: str, limit: Optional[int] = None) -> List[dict]:
        with self.lock:
            if limit:
                rows = self.conn.execute(
                    "SELECT * FROM (SELECT id, role, content, images FROM messages "
                    "WHERE chat_id=? ORDER BY id DESC LIMIT ?) ORDER BY id",
                    (cid, limit),
                ).fetchall()
            else:
                rows = self.conn.execute(
                    "SELECT id, role, content, images FROM messages WHERE chat_id=? ORDER BY id",
                    (cid,),
                ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["images"] = json.loads(d["images"] or "[]")
            out.append(d)
        return out

    def add_message(self, cid: str, role: str, content: str, images: Optional[List[str]] = None) -> int:
        now = _now()
        with self.lock:
            cur = self.conn.execute(
                "INSERT INTO messages(chat_id, role, content, images, created_at) VALUES (?,?,?,?,?)",
                (cid, role, content, json.dumps(images or []), now),
            )
            self.conn.execute("UPDATE chats SET updated_at=? WHERE id=?", (now, cid))
            self.conn.commit()
            return int(cur.lastrowid)

    def pop_last_assistant(self, cid: str) -> bool:
        """Удаляет последнее сообщение, если оно от ассистента (для «Повторить»)."""
        with self.lock:
            r = self.conn.execute(
                "SELECT id, role FROM messages WHERE chat_id=? ORDER BY id DESC LIMIT 1", (cid,)
            ).fetchone()
            if r and r["role"] == "assistant":
                self.conn.execute("DELETE FROM messages WHERE id=?", (r["id"],))
                self.conn.commit()
                return True
        return False

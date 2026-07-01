from __future__ import annotations

import sqlite3
import threading
from pathlib import Path


class Database:
    def __init__(self, db_path: str):
        self.db_path = Path(db_path).resolve()
        self._local = threading.local()

    @property
    def conn(self) -> sqlite3.Connection:
        if not hasattr(self._local, "conn") or self._local.conn is None:
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
            self._local.conn = sqlite3.connect(str(self.db_path))
            self._local.conn.row_factory = sqlite3.Row
            self._local.conn.execute("PRAGMA journal_mode=WAL")
        return self._local.conn

    def initialize(self):
        self.conn.executescript("""
            CREATE TABLE IF NOT EXISTS rooms (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL DEFAULT '',
                url TEXT NOT NULL DEFAULT '',
                room_id TEXT NOT NULL DEFAULT '',
                is_live INTEGER NOT NULL DEFAULT 0,
                last_checked TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS recordings (
                id TEXT PRIMARY KEY,
                room_id TEXT NOT NULL DEFAULT '',
                file_name TEXT NOT NULL DEFAULT '',
                file_path TEXT NOT NULL DEFAULT '',
                file_size INTEGER NOT NULL DEFAULT 0,
                duration INTEGER NOT NULL DEFAULT 0,
                format TEXT NOT NULL DEFAULT 'ts',
                has_subtitle INTEGER NOT NULL DEFAULT 0,
                started_at TEXT NOT NULL DEFAULT '',
                ended_at TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'recording'
            );
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS summaries (
                id TEXT PRIMARY KEY,
                source_type TEXT NOT NULL DEFAULT '',
                source_id TEXT NOT NULL DEFAULT '',
                source_name TEXT NOT NULL DEFAULT '',
                direction TEXT NOT NULL DEFAULT '',
                file_path TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS videos (
                id TEXT PRIMARY KEY,
                aweme_id TEXT NOT NULL DEFAULT '',
                title TEXT NOT NULL DEFAULT '',
                author_name TEXT NOT NULL DEFAULT '',
                url TEXT NOT NULL DEFAULT '',
                cover_url TEXT NOT NULL DEFAULT '',
                file_path TEXT NOT NULL DEFAULT '',
                file_size INTEGER NOT NULL DEFAULT 0,
                duration INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'downloading',
                progress REAL NOT NULL DEFAULT 0.0,
                has_subtitle INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT '',
                completed_at TEXT NOT NULL DEFAULT ''
            );
        """)
        try:
            self.conn.execute("ALTER TABLE rooms ADD COLUMN is_live INTEGER NOT NULL DEFAULT 0")
        except Exception:
            pass
        try:
            self.conn.execute("ALTER TABLE rooms ADD COLUMN last_checked TEXT NOT NULL DEFAULT ''")
        except Exception:
            pass
        try:
            self.conn.execute("ALTER TABLE rooms ADD COLUMN schedule_enabled INTEGER NOT NULL DEFAULT 0")
        except Exception:
            pass
        try:
            self.conn.execute("ALTER TABLE rooms ADD COLUMN schedule_start TEXT NOT NULL DEFAULT ''")
        except Exception:
            pass
        try:
            self.conn.execute("ALTER TABLE rooms ADD COLUMN schedule_end TEXT NOT NULL DEFAULT ''")
        except Exception:
            pass

        self.conn.executescript("""
            CREATE TABLE IF NOT EXISTS directions (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                prompt TEXT NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT ''
            );
        """)
        # Migrate old prompts: remove embedded "\n\n字幕内容：\n{text}"
        sep = "\n\n字幕内容：\n{text}"
        self.conn.execute(
            "UPDATE directions SET prompt = REPLACE(prompt, ?, '') WHERE prompt LIKE ?",
            (sep, f"%{sep}%"),
        )
        # Append dedup instruction if not already present
        dedup = "\n重复部分请进行精简整合。"
        self.conn.execute(
            "UPDATE directions SET prompt = prompt || ? WHERE prompt NOT LIKE ?",
            (dedup, f"%{dedup.strip()}%"),
        )
        # Seed defaults if empty
        count = self.conn.execute("SELECT COUNT(*) FROM directions").fetchone()[0]
        if count == 0:
            from datetime import datetime, timezone
            now = datetime.now(timezone.utc).isoformat()
            dedup = "\n\n重复部分请进行精简整合。"
            defaults = [
                ("1", "观念总结", f"你是一个专业的视频内容分析师。请对以下视频字幕进行观念总结，提取核心观点、论点和结论。{dedup}\n\n请用 Markdown 格式输出：\n## 核心观点\n## 论证过程\n## 结论\n", 1),
                ("2", "话术总结", f"你是一个直播话术分析师。请对以下直播录屏字幕进行话术总结，提取推销技巧、互动策略和表达方式。{dedup}\n\n请用 Markdown 格式输出：\n## 话术特点\n## 互动策略\n## 表达技巧\n## 可借鉴点\n", 2),
                ("3", "内容摘要", f"请对以下字幕内容进行全面的内容摘要，概括主要内容和关键信息。{dedup}\n\n请用 Markdown 格式输出：\n## 概述\n## 主要内容\n## 关键信息\n", 3),
                ("4", "要点提炼", f"请对以下字幕内容进行要点提炼，提取关键要点、数据和结论。{dedup}\n\n请用 Markdown 格式输出：\n## 关键要点\n## 重要数据\n## 结论\n", 4),
                ("5", "时间线整理", f"请对以下字幕内容按时间线梳理重要节点，标注关键事件的时间点。{dedup}\n\n请用 Markdown 格式输出：\n## 时间线\n（按时间顺序列出关键节点）\n", 5),
                ("6", "不足分析", f"你是一个挑剔的直播话术评论员。请分析以下直播录屏或视频内容中存在的话术问题、重大错误、逻辑漏洞和需要改进的地方。{dedup}\n\n请用 Markdown 格式输出：\n## 话术问题\n## 内容错误\n## 逻辑漏洞\n## 改进建议\n", 6),
            ]
            for id, name, prompt, sort_order in defaults:
                self.conn.execute(
                    "INSERT INTO directions (id, name, prompt, sort_order, created_at) VALUES (?, ?, ?, ?, ?)",
                    (id, name, prompt, sort_order, now),
                )
            self.conn.commit()

        self.conn.executescript("""
            CREATE TABLE IF NOT EXISTS tags (
                id TEXT PRIMARY KEY,
                source_type TEXT NOT NULL DEFAULT '',
                source_id TEXT NOT NULL DEFAULT '',
                name TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_tags_source ON tags(source_type, source_id);
            CREATE TABLE IF NOT EXISTS usage_stats (
                id TEXT PRIMARY KEY,
                source_type TEXT NOT NULL DEFAULT '',
                source_id TEXT NOT NULL DEFAULT '',
                provider TEXT NOT NULL DEFAULT '',
                model TEXT NOT NULL DEFAULT '',
                prompt_tokens INTEGER NOT NULL DEFAULT 0,
                completion_tokens INTEGER NOT NULL DEFAULT 0,
                total_tokens INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_stats(created_at);
        """)
        self.conn.commit()

    def execute(self, sql: str, params: tuple = ()):
        cursor = self.conn.execute(sql, params)
        self.conn.commit()
        return cursor

    def fetchone(self, sql: str, params: tuple = ()):  # type: ignore[type-arg]
        return self.conn.execute(sql, params).fetchone()

    def fetchall(self, sql: str, params: tuple = ()):  # type: ignore[type-arg]
        return self.conn.execute(sql, params).fetchall()

    def close(self):
        if hasattr(self._local, "conn") and self._local.conn:
            self._local.conn.close()
            self._local.conn = None

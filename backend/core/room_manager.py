from __future__ import annotations

import asyncio
import logging
import re
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlparse

from backend.models.room import Room
from backend.storage.database import Database
from backend.core.stream_fetcher import StreamFetcher

logger = logging.getLogger("douyin_recorder.room_manager")
_now = lambda: datetime.now(timezone.utc).isoformat()


class RoomManager:
    def __init__(self, db: Database):
        self.db = db

    async def add_room(self, url: str) -> Room:
        room_id = self._extract_room_id(url)
        if not room_id:
            raise ValueError("无法从 URL 中提取房间号")
        existing = self.db.fetchone("SELECT id FROM rooms WHERE room_id = ?", (room_id,))
        if existing:
            raise ValueError(f"房间已存在: {room_id}")
        name = await self._fetch_anchor_name(room_id)
        live_data = await StreamFetcher.fetch_stream_data(room_id)
        is_live = bool(live_data and live_data.get("is_live")) if live_data else False
        room = Room(url=url, room_id=room_id, name=name, is_live=is_live, last_checked=_now())
        self.db.execute(
            "INSERT INTO rooms (id, name, url, room_id, is_live, last_checked, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (room.id, room.name, room.url, room.room_id, int(room.is_live), room.last_checked, room.created_at, room.updated_at),
        )
        logger.info("添加房间: %s (%s) — %s", room_id, name, url)
        return room

    async def _fetch_anchor_name(self, room_id: str) -> str:
        try:
            data = await StreamFetcher.fetch_stream_data(room_id)
            if data and data.get("anchor_name"):
                return data["anchor_name"]
        except Exception as e:
            logger.warning("API获取主播名称失败: %s", e)
        return room_id

    def remove_room(self, room_id: str) -> bool:
        cur = self.db.execute("DELETE FROM rooms WHERE id = ?", (room_id,))
        return cur.rowcount > 0

    def get_room(self, room_id: str) -> Optional[Room]:
        row = self.db.fetchone("SELECT * FROM rooms WHERE id = ?", (room_id,))
        return Room.from_dict(dict(row)) if row else None

    def get_all_rooms(self) -> list[Room]:
        rows = self.db.fetchall("SELECT * FROM rooms ORDER BY created_at DESC")
        return [Room.from_dict(dict(r)) for r in rows]

    def search_rooms(self, keyword: str) -> list[Room]:
        rows = self.db.fetchall(
            "SELECT * FROM rooms WHERE name LIKE ? OR url LIKE ? ORDER BY created_at DESC",
            (f"%{keyword}%", f"%{keyword}%"),
        )
        return [Room.from_dict(dict(r)) for r in rows]

    @staticmethod
    def _extract_room_id(url: str) -> str:
        match = re.search(r"/live/(\d+)", url)
        if not match:
            match = re.search(r"/(\d{5,})(?:\?|$)", url)
        if not match:
            parsed = urlparse(url)
            segs = [s for s in parsed.path.rstrip("/").split("/") if s.isdigit()]
            if segs:
                return segs[-1]
        return match.group(1) if match else ""

    async def check_live_status(self, room: Room) -> bool:
        try:
            data = await StreamFetcher.fetch_stream_data(room.room_id)
            is_live = bool(data and data.get("is_live"))
            self.db.execute(
                "UPDATE rooms SET is_live = ?, last_checked = ? WHERE id = ?",
                (int(is_live), _now(), room.id),
            )
            return is_live
        except Exception as e:
            logger.error("检查开播状态失败: %s", e, exc_info=True)
            return False

    async def refresh_all_statuses(self) -> list[dict]:
        rooms = self.get_all_rooms()
        results = await asyncio.gather(*[self.check_live_status(room) for room in rooms])
        return [{"room_id": rooms[i].id, "is_live": results[i]} for i in range(len(rooms))]

    async def update_room_name_from_api(self, room_id: str) -> str:
        data = await StreamFetcher.fetch_stream_data(room_id)
        if data and data.get("anchor_name"):
            name = data["anchor_name"]
            self.db.execute(
                "UPDATE rooms SET name = ?, updated_at = ? WHERE room_id = ?",
                (name, _now(), room_id),
            )
            return name
        return ""

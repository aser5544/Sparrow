from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from backend.storage.database import Database
from backend.core.recorder import Recorder

logger = logging.getLogger("douyin_recorder.scheduler")


class RecordingScheduler:
    def __init__(self, db: Database, recorder: Recorder):
        self.db = db
        self.recorder = recorder
        self._task: asyncio.Task | None = None

    def start(self):
        if self._task is None:
            self._task = asyncio.create_task(self._loop())
            logger.info("定时录制调度器已启动")

    async def stop(self):
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
            logger.info("定时录制调度器已停止")

    def update_schedule(self, room_db_id: str, enabled: bool, start_time: str, end_time: str):
        self.db.execute(
            "UPDATE rooms SET schedule_enabled = ?, schedule_start = ?, schedule_end = ?, updated_at = ? WHERE id = ?",
            (int(enabled), start_time, end_time, datetime.now(timezone.utc).isoformat(), room_db_id),
        )

    async def _loop(self):
        while True:
            try:
                await self._tick()
            except Exception as e:
                logger.error("调度器运行出错: %s", e, exc_info=True)
            await asyncio.sleep(60)

    async def _tick(self):
        rows = self.db.fetchall(
            "SELECT id, room_id, schedule_start, schedule_end FROM rooms WHERE schedule_enabled = 1"
        )
        if not rows:
            return

        now = datetime.now(timezone.utc)
        current_hhmm = now.strftime("%H:%M")
        active_recording_ids = self.recorder.get_active_recordings()

        for row in rows:
            room_db_id = row["id"]
            douyin_rid = row["room_id"]
            start_str = row["schedule_start"]
            end_str = row["schedule_end"]

            if not start_str or not end_str:
                continue

            in_window = self._is_time_in_window(current_hhmm, start_str, end_str)
            is_recording = douyin_rid in active_recording_ids

            if in_window and not is_recording:
                logger.debug("定时录制: 尝试开始录制 %s", douyin_rid)
                try:
                    from backend.core.stream_fetcher import StreamFetcher
                    data = await StreamFetcher.fetch_stream_data(douyin_rid)
                    if data and data.get("is_live"):
                        config = getattr(self.recorder, "config", None)
                        fmt = config.video_format if config else "ts"
                        await self.recorder.start_recording(douyin_rid, fmt)
                        logger.debug("定时录制: 已开始 %s", douyin_rid)
                except Exception as e:
                    logger.debug("定时录制: 开始失败 %s — %s", douyin_rid, e)

            elif not in_window and is_recording:
                logger.debug("定时录制: 超出时间窗口，停止 %s", douyin_rid)
                try:
                    await self.recorder.stop_recording(douyin_rid)
                except Exception as e:
                    logger.debug("定时录制: 停止失败 %s — %s", douyin_rid, e)

    @staticmethod
    def _is_time_in_window(current: str, start: str, end: str) -> bool:
        if start < end:
            return start <= current < end
        else:
            return current >= start or current < end

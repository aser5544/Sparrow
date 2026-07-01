from __future__ import annotations

import asyncio
import logging
import re
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from backend.models.recording import Recording
from backend.storage.database import Database
from backend.core.stream_fetcher import StreamFetcher

logger = logging.getLogger("douyin_recorder.recorder")


class Recorder:
    def __init__(self, db: Database, save_path: str):
        self.db = db
        self.save_path = Path(save_path)
        self._processes: dict[str, subprocess.Popen] = {}
        self._stream_urls: dict[str, str] = {}
        self._start_times: dict[str, float] = {}
        self._listeners: list = []

    def add_listener(self, listener):
        self._listeners.append(listener)

    async def _notify(self, event: str, room_id: str, **kwargs):
        for listener in self._listeners:
            try:
                await listener({"type": "recording_status", "event": event, "room_id": room_id, **kwargs})
            except Exception as e:
                logger.warning("通知监听器失败: %s", e)

    async def start_recording(self, room_id: str, output_format: str = "ts") -> Recording:
        if room_id in self._processes:
            raise RuntimeError(f"房间 {room_id} 已在录制中")

        stream_data = await StreamFetcher.fetch_stream_data(room_id, no_cache=True)
        if not stream_data:
            raise RuntimeError(f"无法获取 {room_id} 的直播流地址")
        if not stream_data.get("is_live"):
            raise RuntimeError(f"房间 {room_id} 未在直播")
        if not stream_data.get("record_url"):
            raise RuntimeError(f"房间 {room_id} 无可用直播流")

        stream_url = stream_data["record_url"]
        timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

        anchor_name = stream_data.get("anchor_name", "") or room_id
        safe_name = re.sub(r'[\\/:*?"<>|]', "_", anchor_name).strip() or room_id
        if len(safe_name) > 60:
            safe_name = safe_name[:60]

        file_name = f"{safe_name}_{timestamp}.{output_format}"
        output_dir = self.save_path.resolve() / safe_name
        output_dir.mkdir(parents=True, exist_ok=True)
        file_path = str(output_dir / file_name)

        recording = Recording(
            room_id=room_id,
            file_name=file_name,
            file_path=file_path,
            format=output_format,
            started_at=datetime.now(timezone.utc).isoformat(),
            status="recording",
        )
        self.db.execute(
            "INSERT INTO recordings (id, room_id, file_name, file_path, file_size, duration, format, has_subtitle, started_at, ended_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (recording.id, recording.room_id, recording.file_name, recording.file_path, 0, 0, recording.format, 0, recording.started_at, "", "recording"),
        )

        cmd = [
            "ffmpeg",
            "-y",
            "-headers", "Referer: https://live.douyin.com/\r\n",
            "-i", stream_url,
            "-c", "copy",
            "-map", "0",
            file_path,
        ]
        logger.info("FFmpeg 命令: %s", " ".join(cmd))

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )

        self._processes[room_id] = proc
        self._stream_urls[room_id] = stream_url
        self._start_times[room_id] = time.time()

        logger.info("开始录制: %s -> %s", room_id, file_path)
        await self._notify("started", room_id)
        return recording

    async def stop_recording(self, room_id: str) -> Optional[Recording]:
        proc = self._processes.pop(room_id, None)
        self._stream_urls.pop(room_id, None)
        self._start_times.pop(room_id, None)

        if proc is None:
            logger.warning("房间 %s 未在录制", room_id)
            return None

        stderr_output = (b"", None)
        if proc.returncode is None:
            try:
                proc.terminate()
            except ProcessLookupError:
                pass
            try:
                stderr_output = await asyncio.wait_for(proc.communicate(), timeout=5)
            except asyncio.TimeoutError:
                try:
                    proc.kill()
                    stderr_output = await proc.communicate()
                except Exception:
                    pass
            except ProcessLookupError:
                pass
        try:
            await proc.wait()
        except Exception:
            pass

        row = self.db.fetchone(
            "SELECT * FROM recordings WHERE room_id = ? AND status = 'recording' ORDER BY started_at DESC LIMIT 1",
            (room_id,),
        )
        if not row:
            return None
        recording = Recording.from_dict(dict(row))
        recording.status = "completed"
        recording.ended_at = datetime.now(timezone.utc).isoformat()

        video_path = Path(recording.file_path)
        if video_path.exists():
            recording.file_size = video_path.stat().st_size

        stderr_text = ""
        if stderr_output:
            raw = stderr_output[0] if isinstance(stderr_output, tuple) else stderr_output
            if hasattr(raw, 'decode'):
                stderr_text = raw.decode("utf-8", errors="replace")

        if recording.file_size == 0:
            recording.status = "failed"
            logger.error("录制失败 (returncode=%d): %s", proc.returncode, recording.file_path)
            if stderr_text:
                for line in stderr_text.split("\n")[-5:]:
                    line = line.strip()
                    if line:
                        logger.error("FFmpeg: %s", line)
        else:
            recording.status = "completed"
            logger.info("录制完成: %s (%.1f MB, returncode=%d)",
                        recording.file_path, recording.file_size / 1024 / 1024, proc.returncode)

        self.db.execute(
            "UPDATE recordings SET status = ?, ended_at = ?, file_size = ? WHERE id = ?",
            (recording.status, recording.ended_at, recording.file_size, recording.id),
        )
        await self._notify(recording.status, room_id)
        return recording

    def is_recording(self, room_id: str) -> bool:
        proc = self._processes.get(room_id)
        if proc is None:
            return False
        ret = proc.poll()
        if ret is not None:
            self._processes.pop(room_id, None)
            return False
        return True

    def get_active_recordings(self) -> list[str]:
        active = []
        for rid, proc in list(self._processes.items()):
            if proc.poll() is None:
                active.append(rid)
            else:
                self._processes.pop(rid, None)
        return active

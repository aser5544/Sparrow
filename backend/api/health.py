from __future__ import annotations

import logging
import shutil

from fastapi import APIRouter, Request

logger = logging.getLogger("douyin_recorder.api.health")

router = APIRouter()


@router.get("/health")
async def health_check(request: Request):
    ffmpeg_ok = shutil.which("ffmpeg") is not None
    ffprobe_ok = shutil.which("ffprobe") is not None
    engine = request.app.state.subtitle_engine
    subtitle_ready = engine.is_ready() if engine else False

    step = 5 if subtitle_ready else 3

    return {
        "status": "ok",
        "step": step,
        "ffmpeg": ffmpeg_ok,
        "ffprobe": ffprobe_ok,
        "subtitle_model": subtitle_ready,
        "rooms": len(request.app.state.room_manager.get_all_rooms()),
        "active_recordings": len(request.app.state.recorder.get_active_recordings()),
    }

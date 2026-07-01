from __future__ import annotations

import asyncio
import json
import logging
import socket
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.utils.logger import setup_logging
from backend.utils.config import AppConfig
from backend.api.rooms import router as rooms_router
from backend.api.recordings import router as recordings_router
from backend.api.settings import router as settings_router
from backend.api.dashboard import router as dashboard_router
from backend.api.videos import router as videos_router
from backend.api.summaries import router as summaries_router
from backend.api.directions import router as directions_router
from backend.api.tags import router as tags_router
from backend.api.subtitle_search import router as subtitle_search_router
from backend.api.storage import router as storage_router
from backend.api.usage import router as usage_router
from backend.api.ws import router as ws_router, manager as ws_manager
from backend.api.health import router as health_router
from backend.core.scheduler import RecordingScheduler
from backend.core.subtitle import SubtitleEngine
from backend.core.room_manager import RoomManager
from backend.core.recorder import Recorder
from backend.storage.database import Database
from backend.storage.file_manager import FileManager

logger = logging.getLogger("douyin_recorder")


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def create_app() -> FastAPI:
    app = FastAPI(title="Sparrow")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*", "null", "file://"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(rooms_router, prefix="/api")
    app.include_router(recordings_router, prefix="/api")
    app.include_router(settings_router, prefix="/api")
    app.include_router(dashboard_router, prefix="/api")
    app.include_router(videos_router, prefix="/api")
    app.include_router(summaries_router, prefix="/api")
    app.include_router(directions_router, prefix="/api")
    app.include_router(tags_router, prefix="/api")
    app.include_router(subtitle_search_router, prefix="/api")
    app.include_router(storage_router, prefix="/api")
    app.include_router(usage_router, prefix="/api")
    app.include_router(ws_router)
    app.include_router(health_router, prefix="/api")

    output_dir = Path(__file__).resolve().parent.parent / "output"
    output_dir.mkdir(exist_ok=True)
    app.mount("/files", StaticFiles(directory=str(output_dir)), name="files")

    frontend_dir = Path(__file__).resolve().parent.parent / "frontend" / "src"
    if frontend_dir.exists():
        app.mount("/app", StaticFiles(directory=str(frontend_dir), html=True), name="frontend")

    return app


async def main():
    config_path = Path(__file__).resolve().parent.parent / "config" / "default.yaml"
    config = AppConfig.from_yaml(str(config_path))
    setup_logging(config.log_level, str(Path(__file__).resolve().parent.parent / "logs"))

    import shutil
    if shutil.which("ffmpeg") is None:
        logger.warning("FFmpeg 未安装或不在 PATH 中，录制功能将不可用")
    if shutil.which("ffprobe") is None:
        logger.warning("ffprobe 未安装或不在 PATH 中，字幕生成将受限")

    db = Database(config.database_path)
    db.initialize()

    room_manager = RoomManager(db)
    subtitle_engine = SubtitleEngine("funasr")
    file_manager = FileManager(config.save_path)
    recorder = Recorder(db, config.save_path)
    scheduler = RecordingScheduler(db, recorder)
    recorder.config = config

    app = create_app()
    app.state.config = config
    app.state.db = db
    app.state.room_manager = room_manager
    app.state.subtitle_engine = subtitle_engine
    app.state.file_manager = file_manager
    app.state.recorder = recorder
    app.state.scheduler = scheduler

    async def broadcast_recording_status(data: dict):
        await ws_manager.broadcast(data)
    recorder.add_listener(broadcast_recording_status)

    asyncio.create_task(subtitle_engine.load_model())

    port = find_free_port()
    print(json.dumps({"type": "ready", "port": port}), flush=True)

    config_obj = uvicorn.Config(
        app, host="127.0.0.1", port=port,
        log_level="info", access_log=False,
    )
    server = uvicorn.Server(config_obj)

    scheduler.start()
    try:
        await server.serve()
    finally:
        await scheduler.stop()
        from backend.core.browser_fetcher import BrowserFetcher
        await BrowserFetcher.close()


if __name__ == "__main__":
    asyncio.run(main())

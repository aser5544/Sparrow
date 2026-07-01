from __future__ import annotations

import logging
import zipfile
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

logger = logging.getLogger("douyin_recorder.api.storage")

router = APIRouter()


@router.get("/storage/overview")
async def storage_overview(request: Request):
    db = request.app.state.db
    fm = request.app.state.file_manager
    config = request.app.state.config
    output_dir = Path(config.save_path).resolve()

    total_size = 0
    total_files = 0
    rooms_data: dict[str, dict] = {}

    # Aggregate by room via recordings
    recordings = fm.get_recordings()
    rec_size = 0
    rec_files = 0
    for rec in recordings:
        fp = Path(rec["path"])
        room_name = fp.parent.name if fp.parent and fp.parent.name != "output" else "其他"
        size = rec.get("size", 0)
        rec_size += size
        rec_files += 1
        total_size += size
        total_files += 1
        if room_name not in rooms_data:
            rooms_data[room_name] = {"name": room_name, "size": 0, "file_count": 0}
        rooms_data[room_name]["size"] += size
        rooms_data[room_name]["file_count"] += 1

    # Videos
    video_rows = db.fetchall("SELECT file_path, file_size FROM videos")
    video_size = 0
    video_files = 0
    for row in video_rows:
        v = dict(row)
        size = v.get("file_size", 0)
        video_size += size
        video_files += 1
        total_size += size
        total_files += 1

    # Summaries
    summary_dir = output_dir / "summaries"
    summary_size = 0
    summary_files = 0
    if summary_dir.exists():
        for sf in summary_dir.iterdir():
            if sf.suffix == ".md":
                s = sf.stat().st_size
                summary_size += s
                summary_files += 1
                total_size += s
                total_files += 1

    room_list = sorted(rooms_data.values(), key=lambda x: x["size"], reverse=True)
    return {
        "total_size": total_size,
        "total_files": total_files,
        "recording_size": rec_size,
        "recording_files": rec_files,
        "video_size": video_size,
        "video_files": video_files,
        "summary_size": summary_size,
        "summary_files": summary_files,
        "rooms": room_list,
    }


class CleanupRequest(BaseModel):
    room_names: list[str] = []
    before_date: str = ""
    keep_last: int = 0
    include_subtitles: bool = True
    include_summaries: bool = True


@router.post("/storage/cleanup")
async def storage_cleanup(body: CleanupRequest, request: Request):
    db = request.app.state.db
    config = request.app.state.config
    output_dir = Path(config.save_path).resolve()
    deleted = {"recordings": 0, "subtitles": 0, "summaries": 0, "size": 0}
    target_names = set(body.room_names)

    recordings = []
    for rec_dir in output_dir.iterdir():
        if not rec_dir.is_dir() or rec_dir.name == "summaries" or rec_dir.name == "videos":
            continue
        if target_names and rec_dir.name not in target_names:
            continue
        for f in sorted(rec_dir.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
            if f.suffix in (".ts", ".mp4"):
                recordings.append(f)

    if body.keep_last > 0:
        recordings = recordings[body.keep_last:]

    for fp in recordings:
        try:
            sz = fp.stat().st_size
            fp.unlink(missing_ok=True)
            deleted["recordings"] += 1
            deleted["size"] += sz
        except Exception as e:
            logger.warning("删除文件失败 %s: %s", fp, e)

        if body.include_subtitles:
            srt = fp.with_suffix(".srt")
            if srt.exists():
                try:
                    srt.unlink()
                    deleted["subtitles"] += 1
                except Exception as e:
                    logger.warning("删除字幕失败 %s: %s", srt, e)

        # Update DB
        db.execute("UPDATE recordings SET status='deleted' WHERE file_path=?", (str(fp.resolve()),))

    if body.include_summaries:
        summary_dir = output_dir / "summaries"
        if summary_dir.exists():
            for sm_file in summary_dir.iterdir():
                if sm_file.suffix == ".md":
                    try:
                        sm_file.unlink()
                        deleted["summaries"] += 1
                    except Exception as e:
                        logger.warning("删除总结失败 %s: %s", sm_file, e)
            db.execute("DELETE FROM summaries")

    return {"ok": True, "deleted": deleted}


@router.get("/export/package")
async def export_package(request: Request):
    db = request.app.state.db
    config = request.app.state.config
    output_dir = Path(config.save_path).resolve()
    room_id = request.query_params.get("room_id", "")

    buf = BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        # Add recordings + subtitles
        for rec_dir in output_dir.iterdir():
            if not rec_dir.is_dir() or rec_dir.name in ("summaries", "videos"):
                continue
            if room_id:
                row = db.fetchone("SELECT room_id FROM recordings WHERE file_path LIKE ?", (f"%{rec_dir.name}%",))
                if not row or row["room_id"] != room_id:
                    continue
            for f in rec_dir.iterdir():
                if f.suffix in (".ts", ".mp4", ".srt"):
                    zf.write(f, arcname=f"{rec_dir.name}/{f.name}")

        # Add summaries
        summary_dir = output_dir / "summaries"
        if summary_dir.exists():
            for sm_file in summary_dir.iterdir():
                if sm_file.suffix == ".md":
                    zf.write(sm_file, arcname=f"summaries/{sm_file.name}")

    buf.seek(0)
    filename = f"douyin_backup_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.zip"
    return StreamingResponse(
        buf, media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

from __future__ import annotations

import logging
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Request, Query
from pydantic import BaseModel

from backend.core.converter import Converter

logger = logging.getLogger("douyin_recorder.api.recordings")


class DeleteFileRequest(BaseModel):
    file_path: str

router = APIRouter()


@router.get("/rooms/{room_id}/recordings")
async def list_room_recordings(room_id: str, request: Request):
    mgr = request.app.state.room_manager
    room = mgr.get_room(room_id)
    if not room:
        raise HTTPException(status_code=404, detail="房间不存在")
    db = request.app.state.db
    rows = db.fetchall(
        "SELECT * FROM recordings WHERE room_id = ? ORDER BY started_at DESC",
        (room.room_id,),
    )
    return [dict(r) for r in rows]


@router.get("/recordings")
async def list_all_recordings(
    request: Request,
    anchor: Optional[str] = Query(None),
    fmt: Optional[str] = Query(None),
):
    db = request.app.state.db

    fm = request.app.state.file_manager

    if anchor:
        records = fm.get_recordings(room_name=anchor, fmt=fmt or "")
    else:
        records = fm.get_recordings(fmt=fmt or "")

    base = fm.base_path
    enriched = []
    for rec in records:
        srt_path = rec["path"].rsplit(".", 1)[0] + ".srt"
        rec["has_subtitle"] = Path(srt_path).exists()
        row = db.fetchone(
            "SELECT id, started_at, ended_at, duration FROM recordings WHERE file_path = ?",
            (rec["path"],),
        )
        if row:
            rec["recording_id"] = row["id"]
            rec["started_at"] = row["started_at"]
            rec["ended_at"] = row["ended_at"]
            rec["duration"] = row["duration"]
            rec["cover_url"] = f"/recordings/{row['id']}/thumbnail"
        try:
            rel = str(Path(rec["path"]).relative_to(base)).replace("\\", "/")
            rec["file_url"] = f"/files/{rel}"
        except ValueError:
            rec["file_url"] = ""
        enriched.append(rec)
    return enriched


@router.post("/rooms/{room_id}/record")
async def start_record(room_id: str, request: Request):
    mgr = request.app.state.room_manager
    room = mgr.get_room(room_id)
    if not room:
        raise HTTPException(status_code=404, detail="房间不存在")
    douyin_rid = room.room_id
    recorder = request.app.state.recorder
    if recorder.is_recording(douyin_rid):
        raise HTTPException(status_code=400, detail="该房间已在录制中")
    config = request.app.state.config
    try:
        recording = await recorder.start_recording(douyin_rid, config.video_format)
        return recording.to_dict()
    except RuntimeError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/rooms/{room_id}/stop")
async def stop_record(room_id: str, request: Request):
    mgr = request.app.state.room_manager
    room = mgr.get_room(room_id)
    if not room:
        raise HTTPException(status_code=404, detail="房间不存在")
    douyin_rid = room.room_id
    recorder = request.app.state.recorder
    recording = await recorder.stop_recording(douyin_rid)
    if not recording:
        raise HTTPException(status_code=400, detail="该房间未在录制")
    config = request.app.state.config
    db = request.app.state.db

    if config.auto_convert:
        mp4_path = await Converter.to_mp4(recording.file_path, config.delete_source)
        if mp4_path:
            db.execute("UPDATE recordings SET format = 'mp4', file_path = ? WHERE id = ?",
                       (mp4_path, recording.id))
            recording.file_path = mp4_path
            recording.format = "mp4"

    if config.subtitle_enabled:
        eng = request.app.state.subtitle_engine
        if eng.is_ready():
            video_path = recording.file_path
            srt_path = video_path.rsplit(".", 1)[0] + ".srt"
            ok = await eng.generate_srt(video_path, srt_path)
            if ok:
                db.execute("UPDATE recordings SET has_subtitle = 1 WHERE id = ?",
                           (recording.id,))
                recording.has_subtitle = True
        else:
            logger.warning("字幕模型未就绪，跳过字幕生成")

    return recording.to_dict()


@router.post("/recordings/{recording_id}/subtitle")
async def generate_subtitle(recording_id: str, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM recordings WHERE id = ?", (recording_id,))
    if not row:
        raise HTTPException(status_code=404, detail="录制记录不存在")
    recording = dict(row)
    if not recording["file_path"]:
        raise HTTPException(status_code=400, detail="录制文件路径为空")

    eng = request.app.state.subtitle_engine
    if not eng.is_ready():
        raise HTTPException(status_code=503, detail="字幕模型未就绪")

    video_path = recording["file_path"]
    srt_path = video_path.rsplit(".", 1)[0] + ".srt"
    ok = await eng.generate_srt(video_path, srt_path)
    if ok:
        db.execute("UPDATE recordings SET has_subtitle = 1 WHERE id = ?", (recording_id,))
        return {"ok": True, "srt_path": srt_path}
    return {"ok": False, "error": "字幕生成失败"}


@router.get("/recordings/{recording_id}/thumbnail")
async def get_thumbnail(recording_id: str, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM recordings WHERE id = ?", (recording_id,))
    if not row:
        raise HTTPException(status_code=404, detail="录制记录不存在")
    recording = dict(row)
    video_path = recording["file_path"]
    thumb_path = Path(video_path).with_suffix(".thumb.jpg")

    if not thumb_path.exists():
        import asyncio
        proc = await asyncio.create_subprocess_exec(
            "ffmpeg", "-y", "-i", video_path,
            "-vframes", "1", "-s", "320x240",
            "-f", "image2", str(thumb_path),
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            await asyncio.wait_for(proc.wait(), timeout=15)
        except asyncio.TimeoutError:
            proc.kill()
            raise HTTPException(status_code=500, detail="生成缩略图超时")

    if not thumb_path.exists():
        raise HTTPException(status_code=500, detail="缩略图生成失败")

    from fastapi.responses import FileResponse
    return FileResponse(str(thumb_path), media_type="image/jpeg")


@router.get("/recordings/{recording_id}/subtitle")
async def get_subtitle(recording_id: str, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM recordings WHERE id = ?", (recording_id,))
    if not row:
        raise HTTPException(status_code=404, detail="录制记录不存在")
    recording = dict(row)
    srt_path = recording["file_path"].rsplit(".", 1)[0] + ".srt"

    from pathlib import Path
    if not Path(srt_path).exists():
        raise HTTPException(status_code=404, detail="字幕文件不存在")

    from fastapi.responses import FileResponse
    return FileResponse(srt_path, media_type="text/plain", filename=Path(srt_path).name)


class ResolvePathRequest(BaseModel):
    path: str


@router.post("/recordings/resolve-path")
async def resolve_path(body: ResolvePathRequest):
    resolved = str(Path(body.path).resolve())
    return {"resolved": resolved}


def _validate_path_under_save(file_path: str, save_path: str) -> Path:
    resolved = Path(file_path).resolve()
    save_resolved = Path(save_path).resolve()
    try:
        resolved.relative_to(save_resolved)
    except ValueError:
        raise HTTPException(status_code=400, detail="文件路径不在允许的目录内")
    return resolved


@router.post("/recordings/delete-file")
async def delete_recording_file(body: DeleteFileRequest, request: Request):
    file_path = body.file_path
    if not file_path:
        raise HTTPException(status_code=400, detail="文件路径为空")
    config = request.app.state.config
    fpath = _validate_path_under_save(file_path, config.save_path)
    if fpath.exists():
        fpath.unlink()
    srt_path = fpath.with_suffix(".srt")
    if srt_path.exists():
        srt_path.unlink()
    db = request.app.state.db
    db.execute("DELETE FROM recordings WHERE file_path = ?", (file_path,))
    return {"ok": True}


@router.delete("/recordings/{recording_id}")
async def delete_recording(recording_id: str, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM recordings WHERE id = ?", (recording_id,))
    if not row:
        raise HTTPException(status_code=404, detail="录制记录不存在")
    recording = dict(row)
    config = request.app.state.config
    fp = _validate_path_under_save(recording["file_path"], config.save_path)
    if fp.exists():
        fp.unlink()
    srt_path = fp.with_suffix(".srt")
    if srt_path.exists():
        srt_path.unlink()
    db.execute("DELETE FROM recordings WHERE id = ?", (recording_id,))
    return {"ok": True}

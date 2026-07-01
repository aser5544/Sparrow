from __future__ import annotations

import asyncio
import logging
import subprocess
import tempfile
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

logger = logging.getLogger("douyin_recorder.api.rooms")

router = APIRouter()


class AddRoomRequest(BaseModel):
    url: str


@router.get("/rooms")
async def list_rooms(request: Request):
    keyword = request.query_params.get("keyword", "")
    mgr = request.app.state.room_manager
    if keyword:
        rooms = mgr.search_rooms(keyword)
    else:
        rooms = mgr.get_all_rooms()
    result = [r.to_dict() for r in rooms]

    for r in rooms:
        if r.name == r.room_id or not r.name:
            asyncio.create_task(mgr.update_room_name_from_api(r.room_id))

    return result


@router.post("/rooms")
async def add_room(body: AddRoomRequest, request: Request):
    mgr = request.app.state.room_manager
    try:
        room = await mgr.add_room(body.url)
        return room.to_dict()
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/rooms/{room_id}")
async def delete_room(room_id: str, request: Request):
    mgr = request.app.state.room_manager
    if not mgr.remove_room(room_id):
        raise HTTPException(status_code=404, detail="房间不存在")
    return {"ok": True}


@router.get("/rooms/{room_id}")
async def get_room(room_id: str, request: Request):
    mgr = request.app.state.room_manager
    room = mgr.get_room(room_id)
    if not room:
        raise HTTPException(status_code=404, detail="房间不存在")
    return room.to_dict()


@router.get("/rooms/{room_id}/live")
async def check_live(room_id: str, request: Request):
    mgr = request.app.state.room_manager
    room = mgr.get_room(room_id)
    if not room:
        raise HTTPException(status_code=404, detail="房间不存在")
    is_live = await mgr.check_live_status(room)
    return {"room_id": room_id, "is_live": is_live}


@router.get("/rooms/{room_id}/cover")
async def get_room_cover(room_id: str, request: Request):
    mgr = request.app.state.room_manager
    room = mgr.get_room(room_id)
    if not room:
        raise HTTPException(status_code=404, detail="房间不存在")
    from backend.core.stream_fetcher import StreamFetcher
    data = await StreamFetcher.fetch_stream_data(room.room_id)
    cover = data.get("avatar_url", "") if data else ""
    return {"cover_url": cover}


@router.get("/rooms/{room_id}/stream")
async def get_stream_url(room_id: str, request: Request):
    mgr = request.app.state.room_manager
    room = mgr.get_room(room_id)
    if not room:
        raise HTTPException(status_code=404, detail="房间不存在")
    from backend.core.stream_fetcher import StreamFetcher
    data = await StreamFetcher.fetch_stream_data(room.room_id)
    if not data:
        raise HTTPException(status_code=400, detail="无法获取直播流")
    if not data.get("is_live"):
        raise HTTPException(status_code=400, detail="直播间未开播")
    stream_url = data.get("m3u8_url") or data.get("flv_url")
    if not stream_url:
        raise HTTPException(status_code=400, detail="无可用直播流地址")
    return {
        "stream_url": stream_url,
        "is_live": True,
        "anchor_name": data.get("anchor_name", ""),
        "has_commerce": data.get("has_commerce_goods", False),
    }


@router.post("/rooms/{room_id}/subtitle")
async def get_live_subtitle(room_id: str, request: Request):
    try:
        eng = request.app.state.subtitle_engine
        if not eng.is_ready():
            return {"text": ""}
        mgr = request.app.state.room_manager
        room = mgr.get_room(room_id)
        if not room:
            return {"text": ""}
        from backend.core.stream_fetcher import StreamFetcher
        data = await StreamFetcher.fetch_stream_data(room.room_id)
        if not data or not data.get("is_live"):
            return {"text": ""}
        stream_url = data.get("m3u8_url") or data.get("flv_url")
        if not stream_url:
            return {"text": ""}

        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as f:
            temp_wav = f.name
        try:
            proc = await asyncio.create_subprocess_exec(
                "ffmpeg", "-y",
                "-headers", "Referer: https://live.douyin.com/\r\n",
                "-i", stream_url, "-t", "4", "-vn",
                "-ar", "16000", "-ac", "1", temp_wav,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            try:
                await asyncio.wait_for(proc.wait(), timeout=15)
            except asyncio.TimeoutError:
                proc.kill()
                await proc.wait()
                return {"text": ""}
            if proc.returncode != 0:
                return {"text": ""}

            import soundfile as sf
            loop = asyncio.get_event_loop()
            waveform, sr = await loop.run_in_executor(None, sf.read, temp_wav)
            if len(waveform) <= sr * 0.5:
                return {"text": ""}
            text = eng.transcribe_audio(waveform, sr)
            return {"text": text or ""}
        finally:
            Path(temp_wav).unlink(missing_ok=True)
    except Exception as e:
        logger.warning("字幕请求: %s", e)
        return {"text": ""}


class ScheduleRequest(BaseModel):
    schedule_enabled: bool = False
    schedule_start: str = ""
    schedule_end: str = ""


@router.put("/rooms/{room_id}/schedule")
async def update_room_schedule(room_id: str, body: ScheduleRequest, request: Request):
    mgr = request.app.state.room_manager
    room = mgr.get_room(room_id)
    if not room:
        raise HTTPException(status_code=404, detail="房间不存在")
    scheduler = request.app.state.scheduler
    scheduler.update_schedule(room_id, body.schedule_enabled, body.schedule_start, body.schedule_end)
    return {"ok": True}


class BatchRequest(BaseModel):
    room_ids: list[str]


@router.post("/rooms/refresh")
async def refresh_all_live_status(request: Request):
    mgr = request.app.state.room_manager
    return await mgr.refresh_all_statuses()


@router.post("/rooms/batch-record")
async def batch_start_record(body: BatchRequest, request: Request):
    mgr = request.app.state.room_manager
    recorder = request.app.state.recorder
    config = request.app.state.config
    results = []
    for rid in body.room_ids:
        try:
            room = mgr.get_room(rid)
            if not room:
                results.append({"room_id": rid, "ok": False, "error": "房间不存在"})
                continue
            if recorder.is_recording(room.room_id):
                results.append({"room_id": rid, "ok": False, "error": "已在录制中"})
                continue
            rec = await recorder.start_recording(room.room_id, config.video_format)
            results.append({"room_id": rid, "ok": True, "started_at": rec.started_at})
        except Exception as e:
            results.append({"room_id": rid, "ok": False, "error": str(e)})
    return results


@router.post("/rooms/batch-stop")
async def batch_stop_record(body: BatchRequest, request: Request):
    mgr = request.app.state.room_manager
    recorder = request.app.state.recorder
    results = []
    for rid in body.room_ids:
        try:
            room = mgr.get_room(rid)
            if not room:
                results.append({"room_id": rid, "ok": False, "error": "房间不存在"})
                continue
            rec = await recorder.stop_recording(room.room_id)
            if rec:
                results.append({"room_id": rid, "ok": True, "ended_at": rec.ended_at})
            else:
                results.append({"room_id": rid, "ok": False, "error": "未在录制"})
        except Exception as e:
            results.append({"room_id": rid, "ok": False, "error": str(e)})
    return results

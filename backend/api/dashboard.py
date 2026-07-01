from __future__ import annotations

from fastapi import APIRouter, Request

router = APIRouter()


@router.get("/dashboard")
async def dashboard(request: Request):
    import datetime
    db = request.app.state.db
    room_count = db.fetchone("SELECT COUNT(*) as cnt FROM rooms")["cnt"]
    recording_count = db.fetchone("SELECT COUNT(*) as cnt FROM recordings WHERE status = 'recording'")["cnt"]
    today_start = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    today_count = db.fetchone(
        "SELECT COUNT(*) as cnt FROM recordings WHERE started_at LIKE ?",
        (f"{today_start}%",),
    )["cnt"]
    total_files = db.fetchone("SELECT COUNT(*) as cnt FROM recordings")["cnt"]
    total_size = db.fetchone("SELECT COALESCE(SUM(file_size), 0) as sz FROM recordings")["sz"]

    recorder = request.app.state.recorder
    active_recordings = recorder.get_active_recordings()

    return {
        "total_rooms": room_count,
        "active_recordings": len(active_recordings),
        "today_completed": today_count,
        "total_files": total_files,
        "total_size": total_size,
    }

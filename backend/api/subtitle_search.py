from __future__ import annotations

import logging
import re
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request

logger = logging.getLogger("douyin_recorder.api.subtitle_search")

router = APIRouter()


def _parse_srt(srt_path: str) -> list[dict]:
    """Parse SRT file into segments with index, time, and text."""
    path = Path(srt_path)
    if not path.exists():
        return []
    text = path.read_text(encoding="utf-8", errors="replace")
    segments = []
    # SRT pattern: index \n HH:MM:SS,mmm --> HH:MM:SS,mmm \n text \n\n
    blocks = re.split(r"\n\s*\n", text.strip())
    for block in blocks:
        lines = block.strip().split("\n")
        if len(lines) < 3:
            continue
        time_line = lines[1] if len(lines) > 1 else ""
        time_match = re.match(r"(\d{2}:\d{2}:\d{2}[.,]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[.,]\d{3})", time_line)
        if not time_match:
            continue
        text_content = "\n".join(lines[2:]).strip()
        segments.append({
            "start_time": time_match.group(1),
            "end_time": time_match.group(2),
            "text": text_content,
        })
    return segments


@router.get("/subtitles/search")
async def search_subtitles(request: Request):
    q = request.query_params.get("q", "").strip()
    if not q:
        raise HTTPException(status_code=400, detail="请输入搜索关键词")

    source_type = request.query_params.get("source_type", "")
    source_id = request.query_params.get("source_id", "")
    db = request.app.state.db
    config = request.app.state.config
    output_dir = Path(config.save_path).resolve()

    results = []

    # Search videos
    if not source_type or source_type == "video":
        video_rows = db.fetchall("SELECT * FROM videos ORDER BY created_at DESC")
        for row in video_rows:
            v = dict(row)
            if source_id and v["id"] != source_id:
                continue
            srt_path = Path(v["file_path"]).with_suffix(".srt")
            segments = _parse_srt(str(srt_path))
            matches = [seg for seg in segments if q.lower() in seg["text"].lower()]
            if matches:
                results.append({
                    "source_type": "video",
                    "source_id": v["id"],
                    "source_name": v.get("title", "") or v.get("author_name", "") or v.get("aweme_id", ""),
                    "author_name": v.get("author_name", ""),
                    "total_matches": len(matches),
                    "matches": matches[:20],
                })

    # Search recordings
    if not source_type or source_type == "recording":
        rec_rows = db.fetchall("SELECT * FROM recordings ORDER BY started_at DESC")
        for row in rec_rows:
            rec = dict(row)
            if source_id and rec["id"] != source_id:
                continue
            srt_path = Path(rec["file_path"]).with_suffix(".srt")
            segments = _parse_srt(str(srt_path))
            matches = [seg for seg in segments if q.lower() in seg["text"].lower()]
            if matches:
                room = db.fetchone("SELECT name FROM rooms WHERE room_id=?", (rec["room_id"],))
                author = room["name"] if room else ""
                results.append({
                    "source_type": "recording",
                    "source_id": rec["id"],
                    "source_name": rec.get("file_name", "") or Path(rec["file_path"]).stem,
                    "author_name": author,
                    "total_matches": len(matches),
                    "matches": matches[:20],
                })

    return results

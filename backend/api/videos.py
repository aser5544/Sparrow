from __future__ import annotations

import asyncio
import logging
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from backend.core.video_fetcher import VideoFetcher
from backend.models.video import Video

logger = logging.getLogger("douyin_recorder.api.videos")

router = APIRouter()


class ImportVideoRequest(BaseModel):
    url: str


@router.post("/videos/import")
async def import_video(body: ImportVideoRequest, request: Request):
    share_url = VideoFetcher.extract_share_url(body.url)
    if not share_url:
        raise HTTPException(status_code=400, detail="未识别到有效的抖音分享链接")

    resolved = await VideoFetcher.resolve_share_url(share_url)
    if not resolved:
        raise HTTPException(status_code=400, detail="无法解析分享链接")

    aweme_id, video_page_url = resolved

    db = request.app.state.db
    existing = db.fetchone("SELECT id FROM videos WHERE aweme_id = ?", (aweme_id,))
    if existing:
        raise HTTPException(status_code=400, detail="该视频已导入")

    info = await VideoFetcher.get_video_info(aweme_id, video_page_url)
    if not info:
        raise HTTPException(status_code=400, detail="无法获取视频信息")

    author_name = info.get("author_name", "未知作者") or "未知作者"
    title = info.get("title", "") or ""
    safe_author = "".join(c for c in author_name if c.isalnum() or c in " _-")
    safe_title = "".join(c for c in title[:30] if c.isalnum() or c in " _-")
    if not safe_author:
        safe_author = "unknown"
    if not safe_title:
        safe_title = aweme_id
    file_name = f"{safe_title}_{aweme_id}.mp4"
    config = request.app.state.config
    save_path = str(Path(config.save_path).resolve() / "videos" / safe_author / file_name)

    video = Video(
        aweme_id=aweme_id,
        title=info.get("title", ""),
        author_name=author_name,
        url=share_url,
        cover_url=info.get("cover_url", ""),
        file_path=save_path,
        duration=info.get("duration", 0),
        status="downloading",
        progress=0.0,
    )
    db.execute(
        "INSERT INTO videos (id, aweme_id, title, author_name, url, cover_url, file_path, "
        "file_size, duration, status, progress, has_subtitle, created_at, completed_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'downloading', 0.0, 0, ?, '')",
        (video.id, video.aweme_id, video.title, video.author_name, video.url,
         video.cover_url, video.file_path, video.duration, video.created_at),
    )

    video_url = info.get("video_url", "")
    if video_url:
        asyncio.create_task(_download_video_task(video.id, video_url, save_path, db))

    return video.to_dict()


async def _download_video_task(video_id: str, url: str, save_path: str, db):
    def update_progress(pct: float):
        db.execute("UPDATE videos SET progress = ? WHERE id = ?", (round(pct, 1), video_id))

    ok = await VideoFetcher.download_video(url, save_path, progress_callback=update_progress)
    if ok:
        file_size = Path(save_path).stat().st_size
        db.execute(
            "UPDATE videos SET status = 'completed', progress = 100.0, file_size = ?, "
            "completed_at = datetime('now') WHERE id = ?",
            (file_size, video_id),
        )
    else:
        db.execute(
            "UPDATE videos SET status = 'failed' WHERE id = ?",
            (video_id,),
        )


@router.get("/videos")
async def list_videos(request: Request):
    author = request.query_params.get("author", "")
    keyword = request.query_params.get("keyword", "")
    db = request.app.state.db

    sql = "SELECT * FROM videos WHERE 1=1"
    params = []
    if author:
        sql += " AND author_name LIKE ?"
        params.append(f"%{author}%")
    if keyword:
        sql += " AND (author_name LIKE ? OR title LIKE ?)"
        params.extend([f"%{keyword}%", f"%{keyword}%"])
    sql += " ORDER BY created_at DESC"

    rows = db.fetchall(sql, tuple(params)) if params else db.fetchall(
        "SELECT * FROM videos ORDER BY created_at DESC"
    )

    config = request.app.state.config
    output_dir = Path(config.save_path).resolve()

    results = []
    for row in rows:
        v = dict(row)
        srt_path = v["file_path"].rsplit(".", 1)[0] + ".srt"
        v["has_subtitle"] = Path(srt_path).exists()
        v["file_url"] = ""
        if v["file_path"]:
            try:
                fp = Path(v["file_path"])
                if fp.exists():
                    rel = str(fp.relative_to(output_dir)).replace("\\", "/")
                    v["file_url"] = f"/files/{rel}"
            except ValueError:
                pass
        results.append(v)
    return results


@router.delete("/videos/{video_id}")
async def delete_video(video_id: str, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM videos WHERE id = ?", (video_id,))
    if not row:
        raise HTTPException(status_code=404, detail="视频不存在")
    v = dict(row)
    if v["file_path"] and Path(v["file_path"]).exists():
        Path(v["file_path"]).unlink()
    srt_path = v["file_path"].rsplit(".", 1)[0] + ".srt"
    if Path(srt_path).exists():
        Path(srt_path).unlink()
    db.execute("DELETE FROM videos WHERE id = ?", (video_id,))
    return {"ok": True}


@router.post("/videos/{video_id}/subtitle")
async def generate_video_subtitle(video_id: str, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM videos WHERE id = ?", (video_id,))
    if not row:
        raise HTTPException(status_code=404, detail="视频不存在")
    v = dict(row)
    if v["status"] != "completed":
        raise HTTPException(status_code=400, detail="视频未下载完成")
    if not v["file_path"] or not Path(v["file_path"]).exists():
        raise HTTPException(status_code=400, detail="视频文件不存在")

    eng = request.app.state.subtitle_engine
    if not eng.is_ready():
        raise HTTPException(status_code=503, detail="字幕模型未就绪")

    srt_path = v["file_path"].rsplit(".", 1)[0] + ".srt"
    ok = await eng.generate_srt(v["file_path"], srt_path)
    if ok:
        db.execute("UPDATE videos SET has_subtitle = 1 WHERE id = ?", (video_id,))
        return {"ok": True, "srt_path": srt_path}
    return {"ok": False, "error": "字幕生成失败"}

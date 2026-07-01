from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from backend.core.llm_client import call_llm, test_llm_connection
from backend.models.summary import Summary

logger = logging.getLogger("douyin_recorder.api.summaries")

router = APIRouter()


class GenerateRequest(BaseModel):
    source_type: str
    source_id: str
    direction: str
    custom_prompt: str = ""


class UpdateSummaryRequest(BaseModel):
    content: str


@router.get("/summaries/sources")
async def list_sources(request: Request):
    db = request.app.state.db
    config = request.app.state.config
    output_dir = Path(config.save_path).resolve()

    sources = []

    # Videos with subtitles
    video_rows = db.fetchall("SELECT * FROM videos ORDER BY created_at DESC")
    for row in video_rows:
        v = dict(row)
        srt_path = v["file_path"].rsplit(".", 1)[0] + ".srt"
        has_subtitle = Path(srt_path).exists()
        summaries = db.fetchall(
            "SELECT id, direction, created_at FROM summaries WHERE source_type='video' AND source_id=? ORDER BY created_at DESC",
            (v["id"],),
        )
        tag_rows = db.fetchall("SELECT name FROM tags WHERE source_type='video' AND source_id=? ORDER BY created_at", (v["id"],))
        sources.append({
            "type": "video",
            "id": v["id"],
            "name": v["title"] or v["author_name"] or v["aweme_id"],
            "author_name": v["author_name"],
            "duration": v["duration"],
            "file_size": v["file_size"],
            "has_subtitle": has_subtitle,
            "status": v["status"],
            "cover_url": v.get("cover_url", ""),
            "created_at": v.get("created_at", ""),
            "summaries": [dict(s) for s in summaries],
            "tags": [r["name"] for r in tag_rows],
        })

    # Recordings with subtitles
    fm = request.app.state.file_manager
    recordings = fm.get_recordings()
    for rec in recordings:
        fp = Path(rec["path"])
        srt_path = str(fp.with_suffix(".srt"))
        has_subtitle = Path(srt_path).exists()
        row = db.fetchone(
            "SELECT id, started_at, duration FROM recordings WHERE file_path = ?",
            (str(fp.resolve()),),
        )
        rid = row["id"] if row else ""
        room_name = fp.parent.name if fp.parent and fp.parent.name != "output" else ""
        summaries = db.fetchall(
            "SELECT id, direction, created_at FROM summaries WHERE source_type='recording' AND source_id=? ORDER BY created_at DESC",
            (rid,),
        ) if rid else []
        tag_rows = db.fetchall("SELECT name FROM tags WHERE source_type='recording' AND source_id=? ORDER BY created_at", (rid,)) if rid else []
        sources.append({
            "type": "recording",
            "id": rid,
            "name": rec.get("name", "") or fp.stem,
            "author_name": room_name,
            "duration": row["duration"] if row else 0,
            "file_size": rec.get("size", 0),
            "has_subtitle": has_subtitle,
            "status": "completed",
            "cover_url": "",
            "created_at": row["started_at"] if row else "",
            "summaries": [dict(s) for s in summaries],
            "tags": [r["name"] for r in tag_rows],
        })

    sources.sort(key=lambda s: s.get("created_at", "") or "", reverse=True)
    return sources


@router.get("/summaries/prompts")
async def list_prompts(request: Request):
    db = request.app.state.db
    rows = db.fetchall("SELECT name, prompt FROM directions ORDER BY sort_order ASC")
    return {r["name"]: r["prompt"] for r in rows}


@router.post("/summaries/generate")
async def generate_summary(body: GenerateRequest, request: Request):
    db = request.app.state.db

    if not body.custom_prompt:
        row = db.fetchone("SELECT id FROM directions WHERE name=?", (body.direction,))
        if not row:
            raise HTTPException(status_code=400, detail=f"不支持的总结方向: {body.direction}")

    # Get LLM config from settings
    provider = db.fetchone("SELECT value FROM settings WHERE key='llm_provider'")
    api_key = db.fetchone("SELECT value FROM settings WHERE key='llm_api_key'")
    api_url = db.fetchone("SELECT value FROM settings WHERE key='llm_api_url'")
    model = db.fetchone("SELECT value FROM settings WHERE key='llm_model'")

    if not api_key or not api_key["value"]:
        raise HTTPException(status_code=400, detail="请先在设置中配置 LLM API Key")
    if not provider or not provider["value"]:
        raise HTTPException(status_code=400, detail="请先在设置中选择 LLM 供应商")

    provider_val = provider["value"]
    api_key_val = api_key["value"]
    api_url_val = api_url["value"] if api_url else ""
    model_val = model["value"] if model else ""

    # Read subtitle file
    srt_content = _read_subtitle(body.source_type, body.source_id, db, request)
    if srt_content is None:
        raise HTTPException(status_code=400, detail="字幕文件不存在或无法读取")

    if body.custom_prompt:
        prompt = f"{body.custom_prompt}\n\n字幕内容为：\n{srt_content}"
    else:
        row = db.fetchone("SELECT prompt FROM directions WHERE name=?", (body.direction,))
        if row:
            prompt = f"{row['prompt']}\n\n字幕内容为：\n{srt_content}"
        else:
            prompt = f"请对以下内容进行{body.direction}。\n\n{srt_content}"

    # Call LLM
    try:
        result = await call_llm(provider_val, api_key_val, api_url_val, model_val, prompt)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"LLM 调用失败: {e}")

    if not result or not result.get("text"):
        raise HTTPException(status_code=500, detail="LLM 返回内容为空")

    content = result["text"]
    usage = result.get("usage", {})

    # Get source name
    source_name = _get_source_name(body.source_type, body.source_id, db, request)

    # Save .md file
    config = request.app.state.config
    summaries_dir = Path(config.save_path).resolve() / "summaries"
    summaries_dir.mkdir(parents=True, exist_ok=True)

    summary = Summary(
        source_type=body.source_type,
        source_id=body.source_id,
        source_name=source_name,
        direction=body.direction,
    )
    file_name = f"{summary.id}.md"
    file_path = str(summaries_dir / file_name)
    summary.file_path = file_path

    Path(file_path).write_text(content, encoding="utf-8")

    db.execute(
        "INSERT INTO summaries (id, source_type, source_id, source_name, direction, file_path, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (summary.id, summary.source_type, summary.source_id, summary.source_name,
         summary.direction, summary.file_path, summary.created_at, summary.updated_at),
    )

    # Save usage stats
    now = datetime.now(timezone.utc).isoformat()
    db.execute(
        "INSERT INTO usage_stats (id, source_type, source_id, provider, model, prompt_tokens, completion_tokens, total_tokens, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (str(uuid4()), "summary", summary.id, provider_val, model_val,
         usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0),
         usage.get("total_tokens", 0), now),
    )

    return summary.to_dict()


@router.get("/summaries")
async def list_summaries(request: Request):
    keyword = request.query_params.get("keyword", "")
    source_type = request.query_params.get("source_type", "")
    db = request.app.state.db

    sql = "SELECT * FROM summaries WHERE 1=1"
    params = []
    if source_type:
        sql += " AND source_type=?"
        params.append(source_type)
    if keyword:
        sql += " AND (source_name LIKE ? OR direction LIKE ?)"
        params.extend([f"%{keyword}%", f"%{keyword}%"])
    sql += " ORDER BY created_at DESC"

    rows = db.fetchall(sql, tuple(params)) if params else db.fetchall(
        "SELECT * FROM summaries ORDER BY created_at DESC"
    )
    return [dict(r) for r in rows]


@router.get("/summaries/{summary_id}")
async def get_summary(summary_id: str, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM summaries WHERE id=?", (summary_id,))
    if not row:
        raise HTTPException(status_code=404, detail="总结不存在")
    s = dict(row)
    if s["file_path"] and Path(s["file_path"]).exists():
        s["content"] = Path(s["file_path"]).read_text(encoding="utf-8")
    else:
        s["content"] = ""
    return s


@router.put("/summaries/{summary_id}")
async def update_summary(summary_id: str, body: UpdateSummaryRequest, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM summaries WHERE id=?", (summary_id,))
    if not row:
        raise HTTPException(status_code=404, detail="总结不存在")
    s = dict(row)
    if s["file_path"]:
        Path(s["file_path"]).write_text(body.content, encoding="utf-8")
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat()
    db.execute("UPDATE summaries SET updated_at=? WHERE id=?", (now, summary_id))
    return {"ok": True}


@router.delete("/summaries/{summary_id}")
async def delete_summary(summary_id: str, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM summaries WHERE id=?", (summary_id,))
    if not row:
        raise HTTPException(status_code=404, detail="总结不存在")
    s = dict(row)
    if s["file_path"] and Path(s["file_path"]).exists():
        Path(s["file_path"]).unlink()
    db.execute("DELETE FROM summaries WHERE id=?", (summary_id,))
    return {"ok": True}


@router.post("/settings/llm/test")
async def test_llm(request: Request):
    db = request.app.state.db
    provider = db.fetchone("SELECT value FROM settings WHERE key='llm_provider'")
    api_key = db.fetchone("SELECT value FROM settings WHERE key='llm_api_key'")
    api_url = db.fetchone("SELECT value FROM settings WHERE key='llm_api_url'")
    model = db.fetchone("SELECT value FROM settings WHERE key='llm_model'")

    if not api_key or not api_key["value"]:
        raise HTTPException(status_code=400, detail="请先填写 API Key")
    if not provider or not provider["value"]:
        raise HTTPException(status_code=400, detail="请先选择供应商")

    provider_val = provider["value"]
    api_key_val = api_key["value"]
    api_url_val = api_url["value"] if api_url else ""
    model_val = model["value"] if model else ""

    result = await test_llm_connection(provider_val, api_key_val, api_url_val, model_val)
    if result and "连接成功" in result:
        return {"ok": True, "message": result}
    raise HTTPException(status_code=500, detail=f"测试失败: {result}")


def _read_subtitle(source_type: str, source_id: str, db, request: Request) -> str | None:
    config = request.app.state.config
    output_dir = Path(config.save_path).resolve()

    if source_type == "video":
        row = db.fetchone("SELECT * FROM videos WHERE id=?", (source_id,))
        if not row:
            return None
        v = dict(row)
        srt_path = v["file_path"].rsplit(".", 1)[0] + ".srt"
    elif source_type == "recording":
        row = db.fetchone("SELECT * FROM recordings WHERE id=?", (source_id,))
        if not row:
            return None
        rec = dict(row)
        srt_path = rec["file_path"].rsplit(".", 1)[0] + ".srt"
    else:
        return None

    if not Path(srt_path).exists():
        return None
    try:
        raw = Path(srt_path).read_text(encoding="utf-8")
        lines = [l for l in raw.split("\n") if l.strip() and not l.strip().isdigit() and "-->" not in l]
        text = "\n".join(lines)
        if len(text) > 30000:
            text = text[:30000] + "\n\n[注意：字幕过长，已截取前30000字符]"
        return text
    except Exception:
        return None


def _get_source_name(source_type: str, source_id: str, db, request: Request) -> str:
    if source_type == "video":
        row = db.fetchone("SELECT * FROM videos WHERE id=?", (source_id,))
        if row:
            v = dict(row)
            return v.get("title", "") or v.get("author_name", "") or v.get("aweme_id", "")
    elif source_type == "recording":
        row = db.fetchone("SELECT * FROM recordings WHERE id=?", (source_id,))
        if row:
            rec = dict(row)
            return Path(rec.get("file_path", "")).stem or rec.get("file_name", "")
    return source_id

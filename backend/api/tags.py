from __future__ import annotations

import logging
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from backend.core.llm_client import call_llm
from backend.models.tag import Tag

logger = logging.getLogger("douyin_recorder.api.tags")

router = APIRouter()


class AutoTagRequest(BaseModel):
    source_type: str
    source_id: str


def _get_setting(db, key: str) -> str:
    row = db.fetchone("SELECT value FROM settings WHERE key=?", (key,))
    return row["value"] if row else ""


@router.get("/tags")
async def list_tags(request: Request):
    source_type = request.query_params.get("source_type", "")
    source_id = request.query_params.get("source_id", "")
    db = request.app.state.db
    if source_type and source_id:
        rows = db.fetchall(
            "SELECT * FROM tags WHERE source_type = ? AND source_id = ? ORDER BY created_at",
            (source_type, source_id),
        )
    else:
        rows = db.fetchall("SELECT * FROM tags ORDER BY created_at")
    return [Tag.from_dict(dict(r)).to_dict() for r in rows]


@router.post("/tags/auto")
async def auto_tag(body: AutoTagRequest, request: Request):
    db = request.app.state.db

    if body.source_type == "video":
        row = db.fetchone("SELECT file_path FROM videos WHERE id = ?", (body.source_id,))
    else:
        row = db.fetchone("SELECT file_path FROM recordings WHERE id = ?", (body.source_id,))
    if not row:
        raise HTTPException(status_code=404, detail="源不存在")

    file_path = Path(row["file_path"])
    srt_path = file_path.with_suffix(".srt")
    if not srt_path.exists():
        raise HTTPException(status_code=400, detail="该源没有字幕文件")

    srt_text = srt_path.read_text(encoding="utf-8", errors="replace")
    if len(srt_text) > 30000:
        srt_text = srt_text[:30000]

    provider = _get_setting(db, "llm_provider")
    api_key = _get_setting(db, "llm_api_key")
    api_url = _get_setting(db, "llm_api_url")
    model = _get_setting(db, "llm_model")

    if not provider or not api_key:
        raise HTTPException(status_code=400, detail="请先在设置中配置 LLM")

    prompt = (
        "从以下字幕内容中提取 5-10 个标签（关键词或分类），用逗号分隔。只输出标签，不要其他内容。\n\n"
        f"字幕内容：\n{srt_text}"
    )
    result = await call_llm(provider, api_key, api_url, model, prompt)
    if not result or not result.get("text"):
        raise HTTPException(status_code=500, detail="LLM 生成失败")

    content = result["text"]
    usage = result.get("usage", {})

    names = [n.strip() for n in content.replace("，", ",").split(",") if n.strip()]
    if not names:
        raise HTTPException(status_code=500, detail="LLM 未能生成有效标签")

    tags = []
    now = datetime.now(timezone.utc).isoformat()
    for name in names[:20]:
        tag = Tag(source_type=body.source_type, source_id=body.source_id, name=name, created_at=now)
        db.execute(
            "INSERT INTO tags (id, source_type, source_id, name, category, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (tag.id, tag.source_type, tag.source_id, tag.name, tag.category, tag.created_at),
        )
        tags.append(tag.to_dict())

    # Save usage stats
    db.execute(
        "INSERT INTO usage_stats (id, source_type, source_id, provider, model, prompt_tokens, completion_tokens, total_tokens, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (str(uuid4()), "tag", body.source_id, provider, model,
         usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0),
         usage.get("total_tokens", 0), now),
    )

    return tags


@router.delete("/tags/{tag_id}")
async def delete_tag(tag_id: str, request: Request):
    db = request.app.state.db
    cur = db.execute("DELETE FROM tags WHERE id = ?", (tag_id,))
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="标签不存在")
    return {"ok": True}

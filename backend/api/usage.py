from __future__ import annotations

import logging

from fastapi import APIRouter, Request

logger = logging.getLogger("douyin_recorder.api.usage")

router = APIRouter()


@router.get("/usage/stats")
async def get_usage_stats(request: Request):
    db = request.app.state.db

    total = db.fetchone("SELECT SUM(total_tokens) as total, SUM(prompt_tokens) as prompt, SUM(completion_tokens) as completion FROM usage_stats")
    by_provider = db.fetchall(
        "SELECT provider, SUM(total_tokens) as total, SUM(prompt_tokens) as prompt, SUM(completion_tokens) as completion, COUNT(*) as calls "
        "FROM usage_stats GROUP BY provider ORDER BY total DESC"
    )
    recent = db.fetchall(
        "SELECT * FROM usage_stats ORDER BY created_at DESC LIMIT 50"
    )
    daily = db.fetchall(
        "SELECT DATE(created_at) as day, SUM(total_tokens) as total, COUNT(*) as calls "
        "FROM usage_stats GROUP BY day ORDER BY day DESC LIMIT 30"
    )

    return {
        "total": dict(total) if total else {"total": 0, "prompt": 0, "completion": 0},
        "by_provider": [dict(r) for r in by_provider],
        "recent": [dict(r) for r in recent],
        "daily": [dict(r) for r in daily],
    }

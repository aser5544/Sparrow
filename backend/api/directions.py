from __future__ import annotations

import logging
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

logger = logging.getLogger("douyin_recorder.api.directions")

router = APIRouter()


class DirectionBody(BaseModel):
    name: str
    prompt: str


@router.get("/directions")
async def list_directions(request: Request):
    db = request.app.state.db
    rows = db.fetchall("SELECT * FROM directions ORDER BY sort_order ASC")
    return [dict(r) for r in rows]


@router.post("/directions")
async def create_direction(body: DirectionBody, request: Request):
    db = request.app.state.db
    existing = db.fetchone("SELECT id FROM directions WHERE name=?", (body.name,))
    if existing:
        raise HTTPException(status_code=400, detail="该方向名称已存在")
    max_order = db.fetchone("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM directions")
    sort_order = max_order[0] if max_order else 1
    now = datetime.now(timezone.utc).isoformat()
    id = uuid4().hex
    db.execute(
        "INSERT INTO directions (id, name, prompt, sort_order, created_at) VALUES (?, ?, ?, ?, ?)",
        (id, body.name, body.prompt, sort_order, now),
    )
    return {"id": id, "name": body.name, "prompt": body.prompt, "sort_order": sort_order}


@router.put("/directions/{direction_id}")
async def update_direction(direction_id: str, body: DirectionBody, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM directions WHERE id=?", (direction_id,))
    if not row:
        raise HTTPException(status_code=404, detail="方向不存在")
    dup = db.fetchone("SELECT id FROM directions WHERE name=? AND id!=?", (body.name, direction_id))
    if dup:
        raise HTTPException(status_code=400, detail="该方向名称已存在")
    db.execute(
        "UPDATE directions SET name=?, prompt=? WHERE id=?",
        (body.name, body.prompt, direction_id),
    )
    return {"ok": True}


@router.delete("/directions/{direction_id}")
async def delete_direction(direction_id: str, request: Request):
    db = request.app.state.db
    row = db.fetchone("SELECT * FROM directions WHERE id=?", (direction_id,))
    if not row:
        raise HTTPException(status_code=404, detail="方向不存在")
    db.execute("DELETE FROM directions WHERE id=?", (direction_id,))
    return {"ok": True}

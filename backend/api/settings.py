from __future__ import annotations

import logging

from fastapi import APIRouter, Body, HTTPException, Request

from backend.utils.config import AppConfig

logger = logging.getLogger("douyin_recorder.api.settings")

router = APIRouter()

LLM_DEFAULTS = {
    "deepseek": {"url": "https://api.deepseek.com", "model": "deepseek-chat"},
    "openai": {"url": "https://api.openai.com/v1", "model": "gpt-4o-mini"},
    "claude": {"url": "https://api.anthropic.com", "model": "claude-3-5-haiku-20241022"},
    "gemini": {"url": "https://generativelanguage.googleapis.com", "model": "gemini-2.0-flash"},
}

LLM_PROVIDERS = [
    {"id": "deepseek", "name": "DeepSeek"},
    {"id": "openai", "name": "OpenAI"},
    {"id": "claude", "name": "Anthropic Claude"},
    {"id": "gemini", "name": "Google Gemini"},
]


def _save_yaml(config: AppConfig):
    import yaml
    from pathlib import Path
    path = Path(__file__).resolve().parent.parent.parent / "config" / "default.yaml"
    with open(path, "w", encoding="utf-8") as f:
        yaml.dump(config.to_dict(), f, allow_unicode=True, default_flow_style=False)


def _get_llm_setting(db, key: str, default: str = "") -> str:
    row = db.fetchone("SELECT value FROM settings WHERE key=?", (key,))
    return row["value"] if row else default


def _set_llm_setting(db, key: str, value: str):
    db.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=?",
        (key, value, value),
    )


@router.get("/settings/subtitle-models")
async def list_subtitle_models():
    return [{"name": "FunASR Paraformer (中文)", "path": "funasr", "default": True}]


@router.get("/settings/llm-providers")
async def list_llm_providers():
    return LLM_PROVIDERS


@router.get("/settings/llm-defaults")
async def get_llm_defaults():
    return LLM_DEFAULTS


@router.get("/settings")
async def get_settings(request: Request):
    config = request.app.state.config.to_dict()
    db = request.app.state.db
    config["llm_provider"] = _get_llm_setting(db, "llm_provider", "deepseek")
    config["llm_api_key"] = _get_llm_setting(db, "llm_api_key")
    config["llm_api_url"] = _get_llm_setting(db, "llm_api_url", LLM_DEFAULTS["deepseek"]["url"])
    config["llm_model"] = _get_llm_setting(db, "llm_model", LLM_DEFAULTS["deepseek"]["model"])
    return config


@router.put("/settings")
async def save_settings(body: dict = Body(...), request: Request = None):
    config: AppConfig = request.app.state.config
    old_interval = config.check_interval
    old_save_path = config.save_path

    db = request.app.state.db
    llm_keys = {"llm_provider", "llm_api_key", "llm_api_url", "llm_model"}

    for key, value in body.items():
        if key in llm_keys:
            _set_llm_setting(db, key, str(value) if value is not None else "")
            continue
        if hasattr(config, key):
            if key in ("check_interval", "segment_duration", "port"):
                try:
                    value = int(value)
                except (TypeError, ValueError):
                    raise HTTPException(status_code=400, detail=f"{key} 必须为整数")
            elif key in ("segment_enabled", "force_https", "auto_convert", "delete_source", "subtitle_enabled"):
                if isinstance(value, str):
                    value = value.lower() in ("true", "1", "yes")
            setattr(config, key, value)

    _save_yaml(config)
    request.app.state.config = config

    if old_save_path != config.save_path:
        from pathlib import Path
        p = Path(config.save_path).resolve()
        p.mkdir(parents=True, exist_ok=True)
        request.app.state.file_manager.base_path = p
        request.app.state.recorder.save_path = p

    return await get_settings(request)


@router.post("/settings/reset")
async def reset_settings(request: Request):
    config = AppConfig()
    _save_yaml(config)
    request.app.state.config = config
    logger.info("设置已恢复默认")
    return await get_settings(request)

from __future__ import annotations

import json
import logging
from typing import Optional

import httpx

logger = logging.getLogger("douyin_recorder.llm")

async def call_llm(
    provider: str,
    api_key: str,
    api_url: str,
    model: str,
    prompt: str,
    system_prompt: str = "你是一个专业的AI助手，请根据要求准确输出内容。",
) -> Optional[dict]:
    try:
        provider = provider.lower()

        if provider in ("deepseek", "openai"):
            return await _call_openai_compat(api_url, api_key, model, prompt, system_prompt)
        elif provider == "claude":
            return await _call_claude(api_key, model, prompt, system_prompt)
        elif provider == "gemini":
            return await _call_gemini(api_key, model, prompt, system_prompt)
        else:
            logger.error("不支持的 LLM 供应商: %s", provider)
            return None
    except Exception as e:
        logger.error("LLM 调用失败: %s", e, exc_info=True)
        return None


async def test_llm_connection(
    provider: str,
    api_key: str,
    api_url: str,
    model: str,
) -> Optional[str]:
    result = await call_llm(provider, api_key, api_url, model,
                            "请回复'连接成功'四个字，不要输出其他内容。",
                            "你只回复连接成功四个字。")
    if result:
        return result.get("text")
    return None


async def _call_openai_compat(
    base_url: str, api_key: str, model: str, prompt: str, system_prompt: str
) -> Optional[dict]:
    if not base_url:
        base_url = "https://api.deepseek.com" if "deepseek" in model.lower() else "https://api.openai.com/v1"
    base_url = base_url.rstrip("/")
    if not base_url.endswith("/v1"):
        base_url += "/v1"

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.7,
        "max_tokens": 4096,
    }

    async with httpx.AsyncClient(timeout=120, verify=False) as client:
        resp = await client.post(f"{base_url}/chat/completions", headers=headers, json=body)
        resp.raise_for_status()
        data = resp.json()
        content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
        usage = data.get("usage", {})
        return {
            "text": content,
            "usage": {
                "prompt_tokens": usage.get("prompt_tokens", 0),
                "completion_tokens": usage.get("completion_tokens", 0),
                "total_tokens": usage.get("total_tokens", 0),
            },
        }


async def _call_claude(
    api_key: str, model: str, prompt: str, system_prompt: str
) -> Optional[dict]:
    if not api_key:
        return None
    if not model:
        model = "claude-3-5-haiku-20241022"

    headers = {
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
    }
    body = {
        "model": model,
        "max_tokens": 4096,
        "system": system_prompt,
        "messages": [{"role": "user", "content": prompt}],
    }

    async with httpx.AsyncClient(timeout=120, verify=False) as client:
        resp = await client.post("https://api.anthropic.com/v1/messages", headers=headers, json=body)
        resp.raise_for_status()
        data = resp.json()
        content = "".join(block.get("text", "") for block in data.get("content", []) if block.get("type") == "text")
        usage = data.get("usage", {})
        pt = usage.get("input_tokens", 0)
        ct = usage.get("output_tokens", 0)
        return {
            "text": content,
            "usage": {
                "prompt_tokens": pt,
                "completion_tokens": ct,
                "total_tokens": pt + ct,
            },
        }


async def _call_gemini(
    api_key: str, model: str, prompt: str, system_prompt: str
) -> Optional[dict]:
    if not api_key:
        return None
    if not model:
        model = "gemini-2.0-flash"

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    body = {
        "contents": [{"parts": [{"text": f"{system_prompt}\n\n{prompt}"}]}],
        "generationConfig": {
            "maxOutputTokens": 4096,
            "temperature": 0.7,
        },
    }

    async with httpx.AsyncClient(timeout=120, verify=False) as client:
        resp = await client.post(url, json=body)
        resp.raise_for_status()
        data = resp.json()
        candidates = data.get("candidates", [])
        if not candidates:
            return None
        parts = candidates[0].get("content", {}).get("parts", [])
        text = "".join(p.get("text", "") for p in parts)
        usage = data.get("usageMetadata", {})
        pt = usage.get("promptTokenCount", 0)
        ct = usage.get("candidatesTokenCount", 0)
        return {
            "text": text,
            "usage": {
                "prompt_tokens": pt,
                "completion_tokens": ct,
                "total_tokens": usage.get("totalTokenCount", pt + ct),
            },
        }

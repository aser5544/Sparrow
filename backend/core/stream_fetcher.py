from __future__ import annotations

import asyncio
import logging
import random
from typing import Optional

import httpx

from backend.core.browser_fetcher import BrowserFetcher

logger = logging.getLogger("douyin_recorder.stream_fetcher")

USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/121.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/123.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:120.0) Gecko/20100101 Firefox/120.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0",
]


def _random_headers() -> dict:
    ua = random.choice(USER_AGENTS)
    headers = {
        "User-Agent": ua,
        "Referer": "https://live.douyin.com/",
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9",
    }
    if "Chrome/" in ua:
        ver = ua.split("Chrome/")[1].split(".")[0]
        headers["Sec-Ch-Ua"] = f'"Google Chrome";v="{ver}", "Chromium";v="{ver}", "Not?A_Brand";v="99"'
        headers["Sec-Ch-Ua-Mobile"] = "?0"
        headers["Sec-Ch-Ua-Platform"] = '"Windows"'
    return headers


class StreamFetcher:
    _consecutive_failures: int = 0
    _cache: dict[str, tuple[float, dict]] = {}
    _cache_ttl: float = 60.0

    @classmethod
    def _get_cached(cls, room_id: str) -> Optional[dict]:
        entry = cls._cache.get(room_id)
        if entry and entry[0] > __import__("time").time():
            return entry[1]
        return None

    @classmethod
    def _set_cache(cls, room_id: str, data: dict):
        cls._cache[room_id] = (__import__("time").time() + cls._cache_ttl, data)

    @classmethod
    async def fetch_stream_data(cls, room_id: str, no_cache: bool = False) -> Optional[dict]:
        if not no_cache:
            cached = cls._get_cached(room_id)
            if cached:
                return cached
        await asyncio.sleep(random.uniform(0.5, 2.0))

        if cls._consecutive_failures > 0:
            delay = min(2 ** cls._consecutive_failures, 60)
            jitter = random.uniform(0, 10)
            logger.debug("退避 %.1fs（连续失败 %d 次）", delay + jitter, cls._consecutive_failures)
            await asyncio.sleep(delay + jitter)

        headers = _random_headers()

        try:
            async with httpx.AsyncClient(
                follow_redirects=True, timeout=20, verify=False
            ) as client:
                await client.get(
                    f"https://live.douyin.com/{room_id}", headers=headers
                )

                api_url = "https://live.douyin.com/webcast/room/web/enter/"
                ua = headers["User-Agent"]
                if "Chrome/" in ua:
                    chrome_ver = ua.split("Chrome/")[1].split(".")[0]
                elif "Firefox/" in ua:
                    chrome_ver = ua.split("Firefox/")[1].split(".")[0]
                else:
                    chrome_ver = "120"
                params = {
                    "aid": "6383",
                    "app_name": "douyin_web",
                    "live_id": "1",
                    "device_platform": "web",
                    "language": "zh-CN",
                    "enter_from": "web_live",
                    "cookie_enabled": "true",
                    "browser_language": "zh-CN",
                    "browser_platform": "Win32",
                    "browser_name": "Chrome",
                    "browser_version": f"{chrome_ver}.0.0.0",
                    "web_rid": room_id,
                }

                resp = await client.get(api_url, params=params, headers=headers)
                try:
                    data = resp.json()
                except Exception:
                    cls._consecutive_failures += 1
                    logger.warning("抖音 API 返回非 JSON (status=%d): %s",
                                   resp.status_code, resp.text[:120])
                    return None

                if data.get("status_code") != 0:
                    cls._consecutive_failures += 1
                    logger.warning("抖音 API 错误: %s", data.get("status_msg", "unknown"))
                    return None

                cls._consecutive_failures = 0

                enter_info = data.get("data", {})
                room_data_list = enter_info.get("data", [])
                if not room_data_list:
                    logger.warning("未找到房间数据: %s", room_id)
                    return None

                room = room_data_list[0] if isinstance(room_data_list, list) else room_data_list
                author = enter_info.get("user", {})

                anchor_name = author.get("nickname", "") or room.get("owner", {}).get("nickname", "")
                is_live = room.get("status") == 2
                title = room.get("title", "")
                has_commerce_goods = bool(room.get("has_commerce_goods", False))

                avatar_thumb = author.get("avatar_thumb", {})
                avatar_url = ""
                if isinstance(avatar_thumb, dict):
                    url_list = avatar_thumb.get("url_list", [])
                    if url_list:
                        avatar_url = url_list[0].replace("100x100", "200x200")

                stream_url_data = room.get("stream_url", {})
                hls_map = stream_url_data.get("hls_pull_url_map", {})
                flv_map = stream_url_data.get("flv_pull_url", {})

                m3u8_url = None
                flv_url = None

                quality_order = ["FULL_HD1", "HD1", "SD1", "SD2"]
                for q in quality_order:
                    if q in hls_map and not m3u8_url:
                        m3u8_url = hls_map[q]
                    if q in flv_map and not flv_url:
                        flv_url = flv_map[q]

                if not m3u8_url and hls_map:
                    m3u8_url = list(hls_map.values())[0]
                if not flv_url and flv_map:
                    flv_url = list(flv_map.values())[0]

                logger.debug("抖音直播流: %s (%s) — %s%s", anchor_name, "直播中" if is_live else "未开播", title,
                            " [带货]" if has_commerce_goods else "")
                result = {
                    "anchor_name": anchor_name,
                    "is_live": is_live,
                    "title": title,
                    "avatar_url": avatar_url,
                    "has_commerce_goods": has_commerce_goods,
                    "m3u8_url": m3u8_url,
                    "flv_url": flv_url,
                    "record_url": m3u8_url or flv_url,
                    "headers": {"Referer": "https://live.douyin.com/"},
                }
                cls._set_cache(room_id, result)
                return result

        except Exception as e:
            cls._consecutive_failures += 1
            logger.warning("httpx 获取失败，尝试浏览器模式: %s", e)

            result = await BrowserFetcher.fetch_stream_data(room_id)
            if result:
                logger.info("浏览器模式获取成功: %s", room_id)
                cls._consecutive_failures = 0
                cls._set_cache(room_id, result)
            return result

from __future__ import annotations

import asyncio
import json
import logging
from typing import Optional

from playwright.async_api import async_playwright

logger = logging.getLogger("douyin_recorder.browser_fetcher")


class BrowserFetcher:
    _browser = None
    _playwright = None

    @classmethod
    async def _ensure_browser(cls):
        if cls._browser is None:
            cls._playwright = await async_playwright().start()
            cls._browser = await cls._playwright.chromium.launch(
                channel="chrome",
                headless=True,
                args=[
                    "--no-sandbox",
                    "--disable-blink-features=AutomationControlled",
                    "--disable-gpu",
                ],
            )
            logger.info("Playwright 浏览器已启动 (使用系统 Chrome)")

    @classmethod
    async def fetch_stream_data(cls, room_id: str) -> Optional[dict]:
        try:
            await cls._ensure_browser()
            context = await cls._browser.new_context(
                user_agent=(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36"
                ),
                locale="zh-CN",
            )

            # Hide automation
            await context.add_init_script(
                """
                Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
                Object.defineProperty(navigator, 'languages', { get: () => ['zh-CN', 'zh'] });
                Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
                """
            )

            page = await context.new_page()

            # Step 1: Visit live page to get cookies
            await page.goto(f"https://live.douyin.com/{room_id}", wait_until="domcontentloaded")
            await asyncio.sleep(2)

            # Step 2: Call API inside browser
            api_url = (
                f"https://live.douyin.com/webcast/room/web/enter/"
                f"?aid=6383&app_name=douyin_web&live_id=1"
                f"&device_platform=web&language=zh-CN&enter_from=web_live"
                f"&cookie_enabled=true&browser_language=zh-CN&browser_platform=Win32"
                f"&browser_name=Chrome&browser_version=125.0.0.0"
                f"&web_rid={room_id}"
            )

            result = await page.evaluate(
                """
                async (url) => {
                    try {
                        const r = await fetch(url, {
                            headers: {
                                'Accept': 'application/json, text/plain, */*',
                                'Referer': 'https://live.douyin.com/',
                            }
                        });
                        return await r.text();
                    } catch(e) {
                        return JSON.stringify({error: e.message});
                    }
                }
                """,
                api_url,
            )

            await context.close()

            if not result:
                logger.warning("Playwright: API 返回空")
                return None

            data = json.loads(result)
            if "error" in data:
                logger.warning("Playwright: %s", data["error"])
                return None
            if data.get("status_code") != 0:
                logger.warning("Playwright: API 错误 %s", data.get("status_msg", ""))
                return None

            return cls._parse_room_data(data, room_id)

        except Exception as e:
            logger.error("Playwright 获取直播流失败: %s", e, exc_info=True)
            return None

    @classmethod
    def _parse_room_data(cls, data: dict, room_id: str) -> dict:
        enter_info = data.get("data", {})
        room_list = enter_info.get("data", [])
        if not room_list:
            return {"anchor_name": "", "is_live": False, "title": "",
                    "avatar_url": "", "has_commerce_goods": False}

        room = room_list[0] if isinstance(room_list, list) else room_list
        author = enter_info.get("user", {})

        anchor_name = author.get("nickname", "") or room.get("owner", {}).get("nickname", "")
        is_live = room.get("status") == 2
        title = room.get("title", "")
        has_commerce_goods = bool(room.get("has_commerce_goods", False))

        avatar_url = ""
        avatar_thumb = author.get("avatar_thumb", {})
        if isinstance(avatar_thumb, dict):
            url_list = avatar_thumb.get("url_list", [])
            if url_list:
                avatar_url = url_list[0].replace("100x100", "200x200")

        stream_url_data = room.get("stream_url", {})
        hls_map = stream_url_data.get("hls_pull_url_map", {})
        flv_map = stream_url_data.get("flv_pull_url", {})

        m3u8_url = None
        flv_url = None
        for q in ["FULL_HD1", "HD1", "SD1", "SD2"]:
            if q in hls_map and not m3u8_url:
                m3u8_url = hls_map[q]
            if q in flv_map and not flv_url:
                flv_url = flv_map[q]
        if not m3u8_url and hls_map:
            m3u8_url = list(hls_map.values())[0]
        if not flv_url and flv_map:
            flv_url = list(flv_map.values())[0]

        logger.debug("Playwright 获取成功: %s (%s)", anchor_name, "直播中" if is_live else "未开播")
        return {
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

    @classmethod
    async def close(cls):
        if cls._browser:
            try:
                await cls._browser.close()
            except Exception:
                pass
            cls._browser = None
        if cls._playwright:
            try:
                await cls._playwright.stop()
            except Exception:
                pass
            cls._playwright = None
            logger.info("Playwright 浏览器已关闭")

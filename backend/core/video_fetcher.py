from __future__ import annotations

import asyncio
import json
import logging
import random
import re
from pathlib import Path
from typing import Callable, Optional

import httpx

logger = logging.getLogger("douyin_recorder.video_fetcher")

USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
]


def _random_headers() -> dict:
    ua = random.choice(USER_AGENTS)
    headers = {
        "User-Agent": ua,
        "Referer": "https://www.douyin.com/",
        "Accept": "application/json, text/html, */*",
        "Accept-Language": "zh-CN,zh;q=0.9",
    }
    if "Chrome/" in ua:
        ver = ua.split("Chrome/")[1].split(".")[0]
        headers["Sec-Ch-Ua"] = f'"Google Chrome";v="{ver}", "Chromium";v="{ver}", "Not?A_Brand";v="99"'
        headers["Sec-Ch-Ua-Mobile"] = "?0"
        headers["Sec-Ch-Ua-Platform"] = '"Windows"'
    return headers


def _parse_video_detail(detail: dict) -> Optional[dict]:
    author = detail.get("author", {})
    video = detail.get("video", {})

    play_addr = video.get("play_addr", {})
    download_addr = video.get("download_addr", {})
    url_list = play_addr.get("url_list", []) or download_addr.get("url_list", []) or []
    video_url = url_list[0] if url_list else None

    cover = video.get("cover", {}) or {}
    cover_url = ""
    if isinstance(cover.get("url_list"), list) and cover["url_list"]:
        cover_url = cover["url_list"][0]

    author_name = author.get("nickname", "")
    author_avatar = ""
    avatar_thumb = author.get("avatar_thumb", {})
    if isinstance(avatar_thumb, dict):
        al = avatar_thumb.get("url_list", [])
        if al:
            author_avatar = al[0]

    if not video_url:
        return None

    return {
        "title": detail.get("desc", ""),
        "author_name": author_name,
        "author_avatar": author_avatar,
        "cover_url": cover_url,
        "video_url": video_url,
        "duration": video.get("duration", 0),
    }


class VideoFetcher:
    _consecutive_failures: int = 0

    @classmethod
    def extract_share_url(cls, text: str) -> Optional[str]:
        match = re.search(r'https?://v\.douyin\.com/[A-Za-z0-9_-]+/', text)
        return match.group(0) if match else None

    @classmethod
    async def resolve_share_url(cls, url: str) -> Optional[tuple[str, str]]:
        try:
            headers = _random_headers()
            async with httpx.AsyncClient(follow_redirects=True, timeout=20, verify=False) as client:
                resp = await client.get(url, headers=headers)
                final_url = str(resp.url)
                match = re.search(r'/video/(\d+)', final_url)
                if match:
                    aweme_id = match.group(1)
                    logger.info("解析短链接成功: %s -> aweme_id=%s", url, aweme_id)
                    return aweme_id, final_url
                logger.warning("短链接未重定向到视频页面: %s", final_url)
                return None
        except Exception as e:
            logger.warning("解析短链接失败: %s", e)
            return None

    @classmethod
    async def get_video_info(cls, aweme_id: str, video_page_url: str) -> Optional[dict]:
        if cls._consecutive_failures > 0:
            delay = min(2 ** cls._consecutive_failures, 60)
            await asyncio.sleep(delay + random.uniform(0, 5))

        result = await cls._api_get_video_info(aweme_id)
        if result:
            cls._consecutive_failures = 0
            return result

        cls._consecutive_failures += 1
        logger.info("httpx 视频API失败，尝试浏览器模式")
        result = await cls._playwright_get_video_info(aweme_id)
        if result:
            cls._consecutive_failures = 0
        return result

    @classmethod
    async def _api_get_video_info(cls, aweme_id: str) -> Optional[dict]:
        headers = _random_headers()
        try:
            async with httpx.AsyncClient(follow_redirects=True, timeout=20, verify=False) as client:
                await client.get("https://www.douyin.com/", headers=headers)

                params = {
                    "aweme_id": aweme_id,
                    "aid": "6383",
                    "device_platform": "webapp",
                    "channel": "channel_pc_web",
                    "request_source": "600",
                    "origin_type": "video_page",
                }
                resp = await client.get(
                    "https://www.douyin.com/aweme/v1/web/aweme/detail/",
                    params=params, headers=headers,
                )
                data = resp.json()
                if data.get("status_code") != 0:
                    logger.warning("httpx视频API返回错误: %s", data.get("status_msg", "unknown"))
                    return None

                detail = data.get("aweme_detail", {})
                if not detail:
                    logger.warning("httpx视频API未返回aweme_detail")
                    return None

                result = _parse_video_detail(detail)
                if result:
                    logger.info("httpx视频API获取成功: %s (%s)",
                                result["author_name"], result["title"][:30])
                return result
        except Exception as e:
            logger.warning("httpx视频API获取异常: %s", e)
            return None

    @classmethod
    async def _playwright_get_video_info(cls, aweme_id: str) -> Optional[dict]:
        try:
            from backend.core.browser_fetcher import BrowserFetcher
            await BrowserFetcher._ensure_browser()

            context = await BrowserFetcher._browser.new_context(
                user_agent=random.choice(USER_AGENTS),
                locale="zh-CN",
            )
            await context.add_init_script("""
                Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
                Object.defineProperty(navigator, 'languages', { get: () => ['zh-CN', 'zh'] });
            """)
            page = await context.new_page()

            api_result = []

            async def _on_response(resp):
                if resp.status != 200:
                    return
                if '/aweme/v1/web/aweme/detail/' not in resp.url:
                    return
                try:
                    body = await resp.json()
                    if body.get("status_code") == 0 and body.get("aweme_detail"):
                        api_result.append(body)
                except Exception:
                    pass

            page.on("response", lambda r: asyncio.ensure_future(_on_response(r)))

            try:
                await page.goto(
                    f"https://www.douyin.com/video/{aweme_id}",
                    wait_until="domcontentloaded", timeout=30000,
                )
            except Exception as e:
                logger.warning("Playwright页面导航超时: %s", e)

            for _ in range(20):
                if api_result:
                    break
                await asyncio.sleep(0.5)

            await context.close()

            if not api_result:
                logger.warning("Playwright未捕获到视频API响应")
                return None

            detail = api_result[0].get("aweme_detail", {})
            if not detail:
                return None

            parsed = _parse_video_detail(detail)
            if parsed:
                logger.info("Playwright视频获取成功: %s (%s)",
                            parsed["author_name"], parsed["title"][:30])
            return parsed

        except Exception as e:
            logger.error("Playwright视频获取失败: %s", e, exc_info=True)
            return None

    @classmethod
    async def download_video(cls, url: str, save_path: str,
                             progress_callback: Optional[Callable[[float], None]] = None) -> bool:
        headers = _random_headers()
        headers["Referer"] = "https://www.douyin.com/"
        try:
            async with httpx.AsyncClient(follow_redirects=True, timeout=600, verify=False) as client:
                async with client.stream("GET", url, headers=headers) as resp:
                    resp.raise_for_status()
                    total = int(resp.headers.get("content-length", 0))
                    downloaded = 0
                    Path(save_path).parent.mkdir(parents=True, exist_ok=True)
                    with open(save_path, "wb") as f:
                        async for chunk in resp.aiter_bytes(8192):
                            f.write(chunk)
                            downloaded += len(chunk)
                            if total and progress_callback and downloaded % (total // 20 + 1) < 8192:
                                progress_callback(min(downloaded / total * 100, 99.9))

            size = Path(save_path).stat().st_size
            if size > 1024:
                if progress_callback:
                    progress_callback(100.0)
                logger.info("视频下载完成: %s (%d bytes)", save_path, size)
                return True
            Path(save_path).unlink(missing_ok=True)
            logger.warning("视频文件过小: %d bytes", size)
            return False
        except Exception as e:
            logger.error("视频下载失败: %s", e, exc_info=True)
            Path(save_path).unlink(missing_ok=True)
            return False

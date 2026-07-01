from __future__ import annotations

import asyncio
import logging
import subprocess
from pathlib import Path
from typing import Optional

logger = logging.getLogger("douyin_recorder.converter")


class Converter:
    @staticmethod
    async def to_mp4(input_path: str, delete_source: bool = False) -> Optional[str]:
        input_file = Path(input_path)
        if not input_file.exists() or input_file.stat().st_size == 0:
            logger.warning("文件无效（不存在或为空）: %s", input_path)
            return None
        output_path = str(input_file.with_suffix(".mp4"))
        if input_path == output_path:
            logger.info("已是 MP4 格式，跳过转码: %s", input_path)
            return input_path
        cmd = ["ffmpeg", "-y", "-i", input_path, "-c", "copy", "-map", "0", output_path]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            await asyncio.wait_for(proc.wait(), timeout=300)
        except asyncio.TimeoutError:
            proc.kill()
            await proc.wait()
            logger.error("转码超时: %s", input_path)
            return None
        if proc.returncode != 0:
            logger.error("转码失败: %s", input_path)
            return None
        if delete_source:
            input_file.unlink(missing_ok=True)
        logger.info("转码完成: %s", output_path)
        return output_path

from __future__ import annotations

import asyncio
import logging
import os
import subprocess
import tempfile
from pathlib import Path

logger = logging.getLogger("douyin_recorder.subtitle")


class SubtitleEngine:
    def __init__(self, model_type: str = "funasr"):
        os.environ["TQDM_DISABLE"] = "1"
        self._model = None
        self._ready = False
        self._cache_dir = Path(__file__).resolve().parent.parent.parent / "models"
        self._cache_dir.mkdir(parents=True, exist_ok=True)
        modelscope_dir = self._cache_dir / "modelscope"
        modelscope_dir.mkdir(parents=True, exist_ok=True)
        os.environ["MODELSCOPE_CACHE"] = str(modelscope_dir)
        from backend.core.text_optimizer import TextOptimizer
        self._optimizer = TextOptimizer()

    async def load_model(self):
        try:
            import jieba
            jieba.dt.tmp_dir = str(self._cache_dir)
            from funasr import AutoModel
            logger.info("加载 FunASR 模型: paraformer-zh")
            self._model = AutoModel(
                model="paraformer-zh",
                vad_model="fsmn-vad",
                punc_model="ct-punc",
                disable_update=True,
            )
            self._ready = True
            logger.info("FunASR 模型加载完成")
        except Exception as e:
            logger.error("FunASR 模型加载失败: %s", e, exc_info=True)
            self._ready = False

    def is_ready(self) -> bool:
        return self._ready

    def transcribe_audio(self, audio_data, sr: int) -> str:
        if not self._ready:
            return ""
        import numpy as np
        max_val = np.max(np.abs(audio_data))
        if max_val > 0:
            audio_data = audio_data / max_val
        if sr != 16000:
            import librosa
            audio_data = librosa.resample(audio_data, orig_sr=sr, target_sr=16000)
        result = self._model.generate(input=audio_data, sampling_rate=16000)
        if result and isinstance(result, list) and len(result) > 0:
            text = result[0].get("text", "") if isinstance(result[0], dict) else str(result[0])
            return self._optimizer.optimize(text, split=True)
        return ""

    async def generate_srt(self, video_path: str, srt_path: str) -> bool:
        if not self._ready:
            logger.warning("字幕模型未就绪")
            return False

        import soundfile as sf

        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as _tf:
            temp_wav = _tf.name
        try:
            proc = await asyncio.create_subprocess_exec(
                "ffmpeg", "-y",
                "-i", video_path, "-vn", "-ar", "16000", "-ac", "1", temp_wav,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            try:
                await asyncio.wait_for(proc.wait(), timeout=300)
            except asyncio.TimeoutError:
                proc.kill()
                await proc.wait()
                logger.error("字幕: ffmpeg 音频提取超时")
                return False
        except Exception as e:
            logger.error("字幕: 音频提取失败 %s", e)
            Path(temp_wav).unlink(missing_ok=True)
            return False

        loop = asyncio.get_event_loop()
        try:
            waveform, sr = await loop.run_in_executor(None, sf.read, temp_wav)
        except Exception as e:
            logger.error("字幕: 读取音频失败 %s", e)
            Path(temp_wav).unlink(missing_ok=True)
            return False
        finally:
            Path(temp_wav).unlink(missing_ok=True)

        if len(waveform) < sr:
            logger.warning("字幕: 音频过短")
            return False

        duration = len(waveform) / sr
        chunk_sec = 30
        num_chunks = max(1, int(duration / chunk_sec) + (1 if duration % chunk_sec > 0 else 0))
        entries = []

        for i in range(num_chunks):
            start_s = int(i * chunk_sec * sr)
            end_s = int(min((i + 1) * chunk_sec, duration) * sr)
            chunk = waveform[start_s:end_s]
            if len(chunk) < sr:
                continue
            result = self._model.generate(input=chunk, sampling_rate=sr)
            if result and isinstance(result, list) and result:
                text = result[0].get("text", "") if isinstance(result[0], dict) else str(result[0])
                text = text.strip()
                if text:
                    optimized = self._optimizer.optimize(text, split=True)
                    sentences = [s.strip() for s in optimized.split("\n") if s.strip()]
                    chunk_start = i * chunk_sec
                    chunk_end = min((i + 1) * chunk_sec, duration)
                    if len(sentences) > 1:
                        seg_dur = (chunk_end - chunk_start) / len(sentences)
                        for j, sent in enumerate(sentences):
                            seg_s = chunk_start + j * seg_dur
                            seg_e = chunk_start + (j + 1) * seg_dur
                            entries.append((seg_s, seg_e, sent))
                    else:
                        entries.append((chunk_start, chunk_end, sentences[0]))

        if not entries:
            logger.warning("字幕: 无有效文本")
            return False

        with open(srt_path, "w", encoding="utf-8") as f:
            for idx, (start, end, text) in enumerate(entries, 1):
                s_h, s_m, s_s = int(start // 3600), int((start % 3600) // 60), int(start % 60)
                s_ms = int((start % 1) * 1000)
                e_h, e_m, e_s = int(end // 3600), int((end % 3600) // 60), int(end % 60)
                e_ms = int((end % 1) * 1000)
                f.write(f"{idx}\n")
                f.write(f"{s_h:02d}:{s_m:02d}:{s_s:02d},{s_ms:03d} --> {e_h:02d}:{e_m:02d}:{e_s:02d},{e_ms:03d}\n")
                f.write(f"{text}\n\n")

        logger.info("字幕已生成: %s (%d 条, %.1f 秒)", srt_path, len(entries), duration)
        return True

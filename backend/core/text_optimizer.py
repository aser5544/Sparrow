from __future__ import annotations

import logging
import re

logger = logging.getLogger("douyin_recorder.text_optimizer")

# 常见音近/形近字混淆集
CONFUSION_MAP = {
    "在次": "再次", "在说": "再说", "在见": "再见",
    "以经": "已经", "以是": "已是", "以做": "已做",
    "那知": "那种", "那吗": "那么", "那没": "那么",
    "把握": "把握", "把持": "保持",
    "做用": "作用", "做位": "作为", "做品": "作品",
}


class TextOptimizer:
    def __init__(self):
        self._corrector = None

    def _load_corrector(self):
        if self._corrector is None:
            try:
                from pycorrector import Corrector
                self._corrector = Corrector()
                logger.info("pycorrector 模型加载完成")
            except ImportError:
                logger.warning("pycorrector 不可用（需 kenlm），使用规则纠错")
                self._corrector = False
            except Exception as e:
                logger.warning("pycorrector 加载失败: %s，使用规则纠错", e)
                self._corrector = False

    def _fix_confusions(self, text: str) -> str:
        for wrong, right in CONFUSION_MAP.items():
            text = text.replace(wrong, right)
        return text

    def _split_sentences(self, text: str, max_chars: int = 25, min_chars: int = 3) -> list[str]:
        parts = re.split(r"(?<=[。！？.!?\n])", text)
        parts = [p.strip() for p in parts if p.strip()]
        if not parts:
            return []

        result = []
        for part in parts:
            if len(part) <= max_chars:
                result.append(part)
                continue
            segs = re.split(r"(?<=[，,；;])", part)
            for seg in segs:
                if not seg.strip():
                    continue
                if len(seg) <= max_chars:
                    result.append(seg.strip())
                else:
                    for i in range(0, len(seg), max_chars):
                        chunk = seg[i:i + max_chars]
                        if chunk.strip():
                            result.append(chunk.strip())

        merged = []
        for p in result:
            if merged and len(p) < min_chars:
                merged[-1] += p
            else:
                merged.append(p)
        return merged

    def optimize(self, text: str, split: bool = True) -> str:
        if not text or not text.strip():
            return ""

        text = self._fix_confusions(text)

        self._load_corrector()
        if self._corrector and self._corrector is not False:
            try:
                corrected = self._corrector.correct(text)
                if corrected and len(corrected) > 0:
                    text = corrected[0].get("target", text) if isinstance(corrected[0], dict) else text
            except Exception as e:
                logger.debug("pycorrector 纠错失败: %s", e)

        if not split:
            return text

        sentences = self._split_sentences(text)
        return "\n".join(sentences)

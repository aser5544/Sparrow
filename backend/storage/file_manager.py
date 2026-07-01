from __future__ import annotations

import os
from datetime import datetime
from pathlib import Path


class FileManager:
    def __init__(self, base_path: str):
        self.base_path = Path(base_path).resolve()
        self.base_path.mkdir(parents=True, exist_ok=True)

    def ensure_dir(self, sub_dir: str = "") -> Path:
        target = self.base_path / sub_dir if sub_dir else self.base_path
        target.mkdir(parents=True, exist_ok=True)
        return target

    def get_recordings(self, room_name: str = "", fmt: str = "") -> list[dict]:
        results = []
        search_dir = self.base_path / room_name if room_name else self.base_path
        if not search_dir.exists():
            return results

        exclude_dirs = {"videos", "summaries"}
        valid_exts = {"ts", "mp4", "mkv"}
        for dirpath, dirnames, filenames in os.walk(str(search_dir)):
            dirnames[:] = [d for d in dirnames if d not in exclude_dirs]
            for name in filenames:
                ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
                if ext not in valid_exts:
                    continue
                if fmt and ext != fmt:
                    continue
                fpath = Path(dirpath) / name
                try:
                    stat = fpath.stat()
                except OSError:
                    continue
                if room_name:
                    display_name = name
                else:
                    display_name = str(fpath.relative_to(self.base_path)).replace("\\", "/")
                results.append({
                    "name": display_name,
                    "path": str(fpath.resolve()),
                    "size": stat.st_size,
                    "modified": datetime.fromtimestamp(stat.st_mtime).isoformat(),
                })

        results.sort(key=lambda x: x["modified"], reverse=True)
        return results

    def delete_file(self, file_path: str) -> bool:
        try:
            Path(file_path).unlink(missing_ok=True)
            return True
        except OSError:
            return False

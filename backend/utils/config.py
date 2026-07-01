from __future__ import annotations

from dataclasses import dataclass


@dataclass
class AppConfig:
    host: str = "127.0.0.1"
    port: int = 0
    log_level: str = "INFO"
    database_path: str = "data/records.db"
    save_path: str = "output"
    video_format: str = "ts"
    quality: str = "origin"
    check_interval: int = 120
    segment_enabled: bool = False
    segment_duration: int = 3600
    force_https: bool = True
    auto_convert: bool = False
    delete_source: bool = False
    subtitle_enabled: bool = True
    default_room_id: str = ""

    @classmethod
    def from_yaml(cls, path: str) -> AppConfig:
        import yaml
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = yaml.safe_load(f)
        except FileNotFoundError:
            return cls()
        cfg = cls()
        for key, value in (data or {}).items():
            if hasattr(cfg, key):
                setattr(cfg, key, value)
        return cfg

    def to_dict(self) -> dict:
        return {k: v for k, v in self.__dict__.items() if not k.startswith("_")}

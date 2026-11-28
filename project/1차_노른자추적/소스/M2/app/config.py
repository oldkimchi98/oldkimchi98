from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]


def _path_from_env(name: str, default: Path) -> Path:
    value = os.getenv(name, "").strip()
    return Path(value).expanduser().resolve() if value else default


@dataclass(frozen=True)
class Settings:
    project_root: Path = PROJECT_ROOT
    data_mode: str = os.getenv("APP_DATA_MODE", "auto").strip().lower()
    data_db_path: Path = field(
        default_factory=lambda: _path_from_env(
            "DATA_DB_PATH", PROJECT_ROOT / "data" / "processed" / "commercial_area.sqlite3"
        )
    )
    app_db_path: Path = field(
        default_factory=lambda: _path_from_env(
            "APP_DB_PATH", PROJECT_ROOT / "data" / "runtime" / "app.sqlite3"
        )
    )
    checkpoint_dir: Path = field(
        default_factory=lambda: _path_from_env(
            "CHECKPOINT_DIR", PROJECT_ROOT / "data" / "runtime" / "checkpoints"
        )
    )
    agent_provider: str = os.getenv("AGENT_PROVIDER", "none").strip().lower()
    openai_model: str = os.getenv("OPENAI_MODEL", "gpt-4.1-mini").strip()

    def validate(self) -> Settings:
        if self.data_mode not in {"auto", "real", "demo"}:
            raise ValueError("APP_DATA_MODE은 auto, real, demo 중 하나여야 합니다.")
        if self.agent_provider not in {"none", "openai"}:
            raise ValueError("현재 AGENT_PROVIDER는 none 또는 openai만 지원합니다.")
        return self

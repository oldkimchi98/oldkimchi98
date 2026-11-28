from __future__ import annotations

import os
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from ..models import SourceUnavailable


def utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def local_today(timezone_name: str) -> date:
    if timezone_name == "Asia/Seoul":
        return datetime.now(timezone(timedelta(hours=9), name="KST")).date()
    if timezone_name == "UTC":
        return datetime.now(UTC).date()
    try:
        return datetime.now(ZoneInfo(timezone_name)).date()
    except ZoneInfoNotFoundError as exc:
        raise ValueError(
            f"시간대 {timezone_name!r}를 사용할 수 없습니다. Asia/Seoul 또는 UTC를 사용해 주십시오."
        ) from exc


def required_env(source: str, config: dict[str, Any], config_key: str) -> str:
    env_name = config.get(config_key)
    if not isinstance(env_name, str) or not env_name:
        raise SourceUnavailable(source, "invalid_config", f"{config_key} 설정이 필요합니다.")
    value = os.environ.get(env_name)
    if not value:
        raise SourceUnavailable(
            source,
            "missing_credentials",
            f"환경변수 {env_name}가 없어 수집을 건너뜁니다.",
        )
    return value


def clamp_int(value: Any, *, default: int, minimum: int, maximum: int) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return max(minimum, min(parsed, maximum))


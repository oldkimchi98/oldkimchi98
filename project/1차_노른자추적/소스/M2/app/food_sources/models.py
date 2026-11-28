from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass(slots=True)
class Observation:
    source: str
    record_type: str
    keyword: str
    observed_at: str
    title: str | None = None
    published_at: str | None = None
    period_start: str | None = None
    period_end: str | None = None
    value: float | None = None
    unit: str | None = None
    rank: int | None = None
    url: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class CollectionResult:
    source: str
    observations: list[Observation]
    raw_content: bytes
    raw_extension: str
    request_summary: dict[str, Any] = field(default_factory=dict)


class SourceUnavailable(RuntimeError):
    def __init__(self, source: str, code: str, message: str) -> None:
        super().__init__(message)
        self.source = source
        self.code = code


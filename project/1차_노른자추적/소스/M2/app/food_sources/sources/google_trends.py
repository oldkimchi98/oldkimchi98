from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from typing import Any

from ..http import HttpClient
from ..models import CollectionResult, Observation
from .base import utc_now_iso


HT = "{https://trends.google.com/trending/rss}"


class GoogleTrendsCollector:
    name = "google_trends"
    endpoint = "https://trends.google.com/trending/rss"

    def __init__(self, http: HttpClient | None = None) -> None:
        self.http = http or HttpClient()

    def collect(
        self,
        source_config: dict[str, Any],
        keywords: list[str],
        timezone_name: str,
    ) -> CollectionResult:
        del keywords, timezone_name
        geo = str(source_config.get("geo", "KR")).upper()
        language = str(source_config.get("language", "ko"))
        response = self.http.get(self.endpoint, params={"geo": geo, "hl": language})
        observations = self.parse(response.body, observed_at=utc_now_iso())
        return CollectionResult(
            source=self.name,
            observations=observations,
            raw_content=response.body,
            raw_extension="xml",
            request_summary={"endpoint": self.endpoint, "geo": geo, "language": language},
        )

    @classmethod
    def parse(cls, content: bytes, *, observed_at: str) -> list[Observation]:
        root = ET.fromstring(content)
        observations: list[Observation] = []
        for rank, item in enumerate(root.findall(".//item"), start=1):
            title = _text(item, "title")
            if not title:
                continue
            traffic_text = _text(item, f"{HT}approx_traffic")
            news_items = []
            for news in item.findall(f"{HT}news_item"):
                news_items.append(
                    {
                        "title": _text(news, f"{HT}news_item_title"),
                        "url": _text(news, f"{HT}news_item_url"),
                        "source": _text(news, f"{HT}news_item_source"),
                        "snippet": _text(news, f"{HT}news_item_snippet"),
                    }
                )
            observations.append(
                Observation(
                    source=cls.name,
                    record_type="trending_query",
                    keyword=title,
                    title=title,
                    observed_at=observed_at,
                    published_at=_parse_rfc822(_text(item, "pubDate")),
                    value=_parse_traffic(traffic_text),
                    unit="approx_searches_lower_bound" if traffic_text else None,
                    rank=rank,
                    url=_text(item, "link"),
                    metadata={
                        "traffic_text": traffic_text,
                        "picture": _text(item, f"{HT}picture"),
                        "picture_source": _text(item, f"{HT}picture_source"),
                        "news_items": news_items,
                    },
                )
            )
        return observations


def _text(node: ET.Element, path: str) -> str | None:
    value = node.findtext(path)
    return value.strip() if value and value.strip() else None


def _parse_rfc822(value: str | None) -> str | None:
    if not value:
        return None
    try:
        parsed = parsedate_to_datetime(value)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed.astimezone(UTC).isoformat().replace("+00:00", "Z")
    except (TypeError, ValueError):
        return None


def _parse_traffic(value: str | None) -> float | None:
    if not value:
        return None
    normalized = value.upper().replace(",", "").replace("+", "").strip()
    match = re.fullmatch(r"([0-9]+(?:\.[0-9]+)?)([KMB]?)", normalized)
    if not match:
        return None
    multiplier = {"": 1, "K": 1_000, "M": 1_000_000, "B": 1_000_000_000}[match.group(2)]
    return float(match.group(1)) * multiplier


from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Any

from ..http import HttpClient
from ..models import CollectionResult, Observation
from .base import clamp_int, required_env, utc_now_iso


class YouTubeCollector:
    name = "youtube"
    search_endpoint = "https://www.googleapis.com/youtube/v3/search"
    videos_endpoint = "https://www.googleapis.com/youtube/v3/videos"

    def __init__(self, http: HttpClient | None = None) -> None:
        self.http = http or HttpClient()

    def collect(
        self,
        source_config: dict[str, Any],
        keywords: list[str],
        timezone_name: str,
    ) -> CollectionResult:
        del timezone_name
        api_key = required_env(self.name, source_config, "api_key_env")
        api_headers = {"X-Goog-Api-Key": api_key}
        max_results = clamp_int(source_config.get("max_results"), default=10, minimum=1, maximum=50)
        max_keywords = clamp_int(
            source_config.get("max_keywords_per_run"),
            default=5,
            minimum=1,
            maximum=50,
        )
        lookback_hours = clamp_int(
            source_config.get("lookback_hours"),
            default=168,
            minimum=1,
            maximum=24 * 365,
        )
        region_code = str(source_config.get("region_code", "KR")).upper()
        language = str(source_config.get("relevance_language", "ko"))
        published_after = (
            datetime.now(UTC) - timedelta(hours=lookback_hours)
        ).isoformat(timespec="seconds").replace("+00:00", "Z")
        observed_at = utc_now_iso()

        observations: list[Observation] = []
        raw_queries: list[dict[str, Any]] = []
        for keyword in keywords[:max_keywords]:
            search_params = {
                "part": "snippet",
                "q": keyword,
                "type": "video",
                "order": "date",
                "publishedAfter": published_after,
                "regionCode": region_code,
                "relevanceLanguage": language,
                "maxResults": max_results,
                "safeSearch": "moderate",
            }
            search_body = self.http.get(
                self.search_endpoint,
                params=search_params,
                headers=api_headers,
            ).json()
            video_ids = [
                item.get("id", {}).get("videoId")
                for item in search_body.get("items", [])
                if item.get("id", {}).get("videoId")
            ]
            details_body: dict[str, Any] = {"items": []}
            if video_ids:
                details_body = self.http.get(
                    self.videos_endpoint,
                    params={
                        "part": "snippet,statistics,contentDetails",
                        "id": ",".join(video_ids),
                    },
                    headers=api_headers,
                ).json()
            raw_queries.append(
                {
                    "request": search_params,
                    "search_response": search_body,
                    "details_response": details_body,
                }
            )
            observations.extend(
                self.parse_responses(
                    search_body,
                    details_body,
                    keyword=keyword,
                    observed_at=observed_at,
                )
            )

        raw = json.dumps({"queries": raw_queries}, ensure_ascii=False, indent=2).encode("utf-8")
        return CollectionResult(
            source=self.name,
            observations=observations,
            raw_content=raw,
            raw_extension="json",
            request_summary={
                "search_endpoint": self.search_endpoint,
                "videos_endpoint": self.videos_endpoint,
                "keyword_count": min(len(keywords), max_keywords),
                "max_results": max_results,
                "published_after": published_after,
                "region_code": region_code,
                "relevance_language": language,
            },
        )

    @classmethod
    def parse_responses(
        cls,
        search_body: dict[str, Any],
        details_body: dict[str, Any],
        *,
        keyword: str,
        observed_at: str,
    ) -> list[Observation]:
        details_by_id = {
            item.get("id"): item for item in details_body.get("items", []) if item.get("id")
        }
        observations = []
        for rank, result in enumerate(search_body.get("items", []), start=1):
            video_id = result.get("id", {}).get("videoId")
            if not video_id:
                continue
            details = details_by_id.get(video_id, {})
            snippet = details.get("snippet") or result.get("snippet", {})
            statistics = details.get("statistics", {})
            observations.append(
                Observation(
                    source=cls.name,
                    record_type="video",
                    keyword=keyword,
                    title=snippet.get("title"),
                    observed_at=observed_at,
                    published_at=snippet.get("publishedAt"),
                    value=_float_or_none(statistics.get("viewCount")),
                    unit="views",
                    rank=rank,
                    url=f"https://www.youtube.com/watch?v={video_id}",
                    metadata={
                        "video_id": video_id,
                        "channel_id": snippet.get("channelId"),
                        "channel_title": snippet.get("channelTitle"),
                        "description": str(snippet.get("description", ""))[:1000],
                        "like_count": _int_or_none(statistics.get("likeCount")),
                        "comment_count": _int_or_none(statistics.get("commentCount")),
                        "duration": details.get("contentDetails", {}).get("duration"),
                        "live_broadcast_content": snippet.get("liveBroadcastContent"),
                    },
                )
            )
        return observations


def _float_or_none(value: Any) -> float | None:
    try:
        return float(value) if value not in {None, ""} else None
    except (TypeError, ValueError):
        return None


def _int_or_none(value: Any) -> int | None:
    try:
        return int(value) if value not in {None, ""} else None
    except (TypeError, ValueError):
        return None


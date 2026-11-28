from __future__ import annotations

import json
from datetime import date, timedelta
from typing import Any

from ..http import HttpClient
from ..models import CollectionResult, Observation
from .base import clamp_int, local_today, required_env, utc_now_iso


class NaverShoppingInsightCollector:
    name = "naver_shopping_insight"
    endpoint = "https://naverapihub.apigw.ntruss.com/shopping/v1/category/keywords"
    earliest_date = date(2017, 8, 1)

    def __init__(self, http: HttpClient | None = None) -> None:
        self.http = http or HttpClient()

    def collect(
        self,
        source_config: dict[str, Any],
        keywords: list[str],
        timezone_name: str,
    ) -> CollectionResult:
        client_id = required_env(self.name, source_config, "client_id_env")
        client_secret = required_env(self.name, source_config, "client_secret_env")
        headers = {
            "X-NCP-APIGW-API-KEY-ID": client_id,
            "X-NCP-APIGW-API-KEY": client_secret,
        }
        category = str(source_config.get("category", "")).strip()
        if not category:
            raise ValueError("naver_shopping_insight.category 쇼핑 분야 코드가 필요합니다.")

        today = local_today(timezone_name)
        lookback_days = clamp_int(
            source_config.get("lookback_days"),
            default=90,
            minimum=1,
            maximum=3650,
        )
        requested_start = today - timedelta(days=lookback_days - 1)
        start_date = max(requested_start, self.earliest_date).isoformat()
        end_date = today.isoformat()
        time_unit = str(source_config.get("time_unit", "date"))
        if time_unit not in {"date", "week", "month"}:
            raise ValueError(
                "naver_shopping_insight.time_unit은 date, week, month 중 하나여야 합니다."
            )

        max_keywords = clamp_int(
            source_config.get("max_keywords_per_run"),
            default=20,
            minimum=1,
            maximum=100,
        )
        selected_keywords = keywords[:max_keywords]
        groups = [{"name": keyword, "param": [keyword]} for keyword in selected_keywords]
        batches = [groups[index : index + 5] for index in range(0, len(groups), 5)]
        observed_at = utc_now_iso()
        observations: list[Observation] = []
        raw_batches: list[dict[str, Any]] = []

        for batch_index, batch in enumerate(batches, start=1):
            payload: dict[str, Any] = {
                "startDate": start_date,
                "endDate": end_date,
                "timeUnit": time_unit,
                "category": category,
                "keyword": batch,
            }
            for optional in ("device", "gender", "ages"):
                if source_config.get(optional):
                    payload[optional] = source_config[optional]
            response = self.http.post_json(self.endpoint, payload, headers=headers)
            body = response.json()
            raw_batches.append({"request": payload, "response": body})
            observations.extend(
                self.parse_response(
                    body,
                    observed_at=observed_at,
                    category=category,
                    batch_id=f"batch-{batch_index}",
                    batch_groups=[item["name"] for item in batch],
                )
            )

        raw = json.dumps({"batches": raw_batches}, ensure_ascii=False, indent=2).encode("utf-8")
        return CollectionResult(
            source=self.name,
            observations=observations,
            raw_content=raw,
            raw_extension="json",
            request_summary={
                "endpoint": self.endpoint,
                "start_date": start_date,
                "end_date": end_date,
                "time_unit": time_unit,
                "category": category,
                "keyword_count": len(selected_keywords),
                "request_count": len(batches),
            },
        )

    @classmethod
    def parse_response(
        cls,
        body: dict[str, Any],
        *,
        observed_at: str,
        category: str,
        batch_id: str | None = None,
        batch_groups: list[str] | None = None,
    ) -> list[Observation]:
        observations = []
        for result in body.get("results", []):
            title = str(result.get("title", "")).strip()
            keywords = [str(value) for value in result.get("keyword", [])]
            if not title:
                continue
            for data in result.get("data", []):
                ratio = data.get("ratio")
                observations.append(
                    Observation(
                        source=cls.name,
                        record_type="shopping_search_click_interest",
                        keyword=title,
                        title=title,
                        observed_at=observed_at,
                        period_start=data.get("period"),
                        value=float(ratio) if ratio is not None else None,
                        unit="relative_click_interest_0_100_within_request",
                        metadata={
                            "keywords": keywords,
                            "category": category,
                            "time_unit": body.get("timeUnit"),
                            "normalization_scope": "request_batch",
                            "batch_id": batch_id,
                            "batch_groups": batch_groups or [],
                            "caveat": "쇼핑 검색 클릭량의 상대값이며 판매량이나 구매량이 아님",
                        },
                    )
                )
        return observations

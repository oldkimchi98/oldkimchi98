from __future__ import annotations

import json
from datetime import timedelta
from typing import Any

from ..http import HttpClient
from ..models import CollectionResult, Observation
from .base import clamp_int, local_today, required_env, utc_now_iso


class NaverDataLabCollector:
    name = "naver_datalab"
    endpoint = "https://naverapihub.apigw.ntruss.com/search-trend/v1/search"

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
        today = local_today(timezone_name)
        lookback_days = clamp_int(source_config.get("lookback_days"), default=90, minimum=1, maximum=3650)
        start_date = (today - timedelta(days=lookback_days - 1)).isoformat()
        end_date = today.isoformat()
        time_unit = str(source_config.get("time_unit", "date"))
        if time_unit not in {"date", "week", "month"}:
            raise ValueError("naver_datalab.time_unit은 date, week, month 중 하나여야 합니다.")

        groups = _keyword_groups(source_config, keywords)
        batches = [groups[index : index + 5] for index in range(0, len(groups), 5)]
        observations: list[Observation] = []
        raw_batches: list[dict[str, Any]] = []
        observed_at = utc_now_iso()
        for batch_index, batch in enumerate(batches, start=1):
            payload: dict[str, Any] = {
                "startDate": start_date,
                "endDate": end_date,
                "timeUnit": time_unit,
                "keywordGroups": batch,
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
                    batch_id=f"batch-{batch_index}",
                    batch_groups=[item["groupName"] for item in batch],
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
                "group_count": len(groups),
                "request_count": len(batches),
            },
        )

    @classmethod
    def parse_response(
        cls,
        body: dict[str, Any],
        *,
        observed_at: str,
        batch_id: str | None = None,
        batch_groups: list[str] | None = None,
    ) -> list[Observation]:
        observations = []
        for result in body.get("results", []):
            title = str(result.get("title", "")).strip()
            keywords = [str(value) for value in result.get("keywords", [])]
            if not title:
                continue
            for data in result.get("data", []):
                ratio = data.get("ratio")
                observations.append(
                    Observation(
                        source=cls.name,
                        record_type="search_interest",
                        keyword=title,
                        title=title,
                        observed_at=observed_at,
                        period_start=data.get("period"),
                        value=float(ratio) if ratio is not None else None,
                        unit="relative_interest_0_100_within_request",
                        metadata={
                            "keywords": keywords,
                            "time_unit": body.get("timeUnit"),
                            "normalization_scope": "request_batch",
                            "batch_id": batch_id,
                            "batch_groups": batch_groups or [],
                        },
                    )
                )
        return observations


def _keyword_groups(source_config: dict[str, Any], keywords: list[str]) -> list[dict[str, Any]]:
    configured = source_config.get("keyword_groups")
    if configured is None:
        return [{"groupName": keyword, "keywords": [keyword]} for keyword in keywords]
    if not isinstance(configured, list) or not configured:
        raise ValueError("naver_datalab.keyword_groups는 비어 있지 않은 배열이어야 합니다.")
    groups = []
    for item in configured:
        if not isinstance(item, dict):
            raise ValueError("keyword_groups의 각 값은 객체여야 합니다.")
        group_name = item.get("groupName")
        group_keywords = item.get("keywords")
        if not isinstance(group_name, str) or not group_name.strip():
            raise ValueError("각 keyword group에는 groupName이 필요합니다.")
        if not isinstance(group_keywords, list) or not 1 <= len(group_keywords) <= 20:
            raise ValueError("각 keyword group의 keywords는 1~20개여야 합니다.")
        groups.append({"groupName": group_name.strip(), "keywords": group_keywords})
    return groups


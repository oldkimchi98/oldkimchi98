from __future__ import annotations

import calendar
import csv
import hashlib
import json
import math
import random
from datetime import date, timedelta
from itertools import pairwise
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

FEATURE_VERSION = "growth-features-v1"
DATA_VERSION = "synthetic-panel-seed-42-v1"
METRICS = ("estimated_sales", "store_count", "foot_traffic", "deposit", "monthly_rent")


def period_index(period: str) -> int:
    import re

    if not re.fullmatch(r"\d{4}-Q[1-4]", period):
        raise ValueError("분기는 YYYY-QN 형식이어야 합니다.")
    return int(period[:4]) * 4 + int(period[-1]) - 1


def period_name(index: int) -> str:
    return f"{index // 4}-Q{index % 4 + 1}"


def period_end(period: str) -> date:
    period_index(period)
    month = int(period[-1]) * 3
    return date(int(period[:4]), month, calendar.monthrange(int(period[:4]), month)[1])


class Weights(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    growth: float = Field(0.5, ge=0, le=1)
    demand: float = Field(0.15, ge=0, le=1)
    stability: float = Field(0.15, ge=0, le=1)
    competition_balance: float = Field(0.1, ge=0, le=1)
    data_quality: float = Field(0.1, ge=0, le=1)

    @model_validator(mode="after")
    def total(self):
        if abs(sum(self.model_dump().values()) - 1) > 1e-6:
            raise ValueError("가중치 합계는 1이어야 합니다.")
        return self


class GrowthRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    industry_code: str = Field(min_length=1, max_length=40)
    as_of_period: str = Field(pattern=r"^\d{4}-Q[1-4]$")
    as_of_date: date | None = None
    forecast_horizon: Literal[1] = 1
    regions: list[str] = Field(default_factory=list, max_length=100)
    candidate_count: int = Field(5, ge=1, le=30)
    total_budget: float | None = Field(None, ge=0)
    max_deposit: float | None = Field(None, ge=0)
    max_monthly_rent: float | None = Field(None, ge=0)
    min_data_coverage: float = Field(0.7, ge=0, le=1)
    max_competition: float | None = Field(None, ge=0)
    risk_preference: Literal["low", "medium", "high"] = "medium"
    excluded_regions: list[str] = Field(default_factory=list, max_length=100)
    weights: Weights = Field(default_factory=Weights)
    user_note: str = Field("", max_length=2000)

    @model_validator(mode="after")
    def normalize(self):
        self.regions = sorted(set(self.regions))
        self.excluded_regions = sorted(set(self.excluded_regions))
        if self.as_of_date and self.as_of_date > period_end(self.as_of_period):
            raise ValueError("예측 시각은 기준 분기 말보다 늦을 수 없습니다.")
        return self


class Observation(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    commercial_area_id: str
    commercial_area_name: str
    district_code: str
    district_name: str
    industry_code: str
    industry_name: str
    year_quarter: str = Field(pattern=r"^\d{4}-Q[1-4]$")
    estimated_sales: float | None = Field(None, ge=0)
    store_count: float | None = Field(None, ge=0)
    foot_traffic: float | None = Field(None, ge=0)
    deposit: float | None = Field(None, ge=0)
    monthly_rent: float | None = Field(None, ge=0)
    source_name: str = Field(min_length=1)
    source_url: str = Field(min_length=1)
    observed_at: date
    published_at: date
    spatial_boundary_version: str = Field(min_length=1)
    data_version: str = Field(min_length=1)
    is_demo_data: bool
    sales_unit: Literal["KRW"] = "KRW"

    @model_validator(mode="after")
    def dates(self):
        if self.observed_at != period_end(self.year_quarter):
            raise ValueError("observed_at은 관측 분기 말이어야 합니다.")
        if self.published_at < self.observed_at:
            raise ValueError("공개일이 관측 종료일보다 빠릅니다.")
        return self


class Panel:
    def __init__(self, rows: list[Observation]):
        self.rows = rows
        keys = [
            (r.commercial_area_id, r.industry_code, r.year_quarter, r.published_at) for r in rows
        ]
        if len(keys) != len(set(keys)):
            raise ValueError("중복 관측 버전")
        if len({r.is_demo_data for r in rows}) > 1:
            raise ValueError("실제·데모 데이터 혼합 금지")
        if len({r.spatial_boundary_version for r in rows}) > 1:
            raise ValueError("공간 경계 버전 불일치; 명시적인 교차표가 필요합니다.")
        if len({r.data_version for r in rows}) > 1:
            raise ValueError("패널 데이터 버전 불일치")
        self.is_demo_data = bool(rows and rows[0].is_demo_data)
        self.data_version = rows[0].data_version if rows else "unavailable"

    def snapshot(self, industry: str, period: str, cutoff: date) -> dict[str, list[Observation]]:
        latest = {}
        for row in self.rows:
            if row.industry_code != industry or row.year_quarter > period:
                continue
            if row.published_at > cutoff or row.observed_at > cutoff:
                continue
            key = (row.commercial_area_id, row.year_quarter)
            if key not in latest or latest[key].published_at < row.published_at:
                latest[key] = row
        groups = {}
        for row in latest.values():
            groups.setdefault(row.commercial_area_id, []).append(row)
        return {key: sorted(value, key=lambda r: r.year_quarter) for key, value in groups.items()}

    def catalog(self):
        return {
            "industries": [
                {"code": code, "name": name}
                for code, name in sorted({(r.industry_code, r.industry_name) for r in self.rows})
            ],
            "regions": [
                {"code": code, "name": name}
                for code, name in sorted({(r.district_code, r.district_name) for r in self.rows})
            ],
            "periods": sorted({r.year_quarter for r in self.rows}),
        }


def synthetic_panel() -> Panel:
    rng = random.Random(42)
    rows = []
    start = period_index("2020-Q1")
    for industry in range(2):
        for area in range(24):
            sales = 90_000_000 + area * 3_000_000
            for t in range(24):
                trend = (area % 3 - 1) * 0.025
                sales *= math.exp(
                    trend + 0.06 * math.sin(t * math.pi / 2 + industry) + rng.gauss(0, 0.015)
                )
                period = period_name(start + t)
                end = period_end(period)
                rows.append(
                    Observation(
                        commercial_area_id=f"S{area:03}",
                        commercial_area_name=f"가상 상권 {area:02}",
                        district_code=f"D{area % 3}",
                        district_name=f"가상 지역 {area % 3}",
                        industry_code=f"SYN{industry}",
                        industry_name=["데모 카페", "데모 음식점"][industry],
                        year_quarter=period,
                        estimated_sales=round(sales),
                        store_count=8 + area,
                        foot_traffic=None if area == 23 else 600 + area * 25 + t * 4,
                        deposit=None if area == 23 else 20_000_000 + area * 1_000_000,
                        monthly_rent=None if area == 23 else 800_000 + area * 30_000,
                        source_name="고정 시드 합성 패널",
                        source_url="demo://panel/seed-42",
                        observed_at=end,
                        published_at=end + timedelta(days=45),
                        spatial_boundary_version="synthetic-boundary-v1",
                        data_version=DATA_VERSION,
                        is_demo_data=True,
                    )
                )
    return Panel(rows)


def load_panel(path: Path) -> Panel:
    # Server configuration supplies this path; API requests never supply paths.
    if path.suffix == ".csv":
        with path.open(encoding="utf-8-sig", newline="") as handle:
            raw = list(csv.DictReader(handle))
        for row in raw:
            for key in METRICS:
                if row.get(key) == "":
                    row[key] = None
    else:
        raw = json.loads(path.read_text(encoding="utf-8-sig"))
    return Panel([Observation.model_validate(row) for row in raw])


def feature_vector(history: list[Observation]) -> dict | None:
    # Use the last five CONSECUTIVE observations, never future values or silent imputation.
    if len(history) < 5:
        return None
    selected = history[-5:]
    indices = [period_index(r.year_quarter) for r in selected]
    if indices != list(range(indices[0], indices[0] + 5)):
        return None
    if any(r.estimated_sales is None for r in selected):
        return None
    logs = [math.log1p(r.estimated_sales) for r in selected]
    changes = [b - a for a, b in pairwise(logs)]
    mean = sum(changes) / len(changes)
    volatility = math.sqrt(sum((x - mean) ** 2 for x in changes) / len(changes))
    return {
        "values": [
            changes[-1],
            mean,
            logs[-1] - logs[0],
            volatility,
            math.sin(indices[-1] * math.pi / 2),
            math.cos(indices[-1] * math.pi / 2),
        ],
        "last_change": changes[-1],
        "trend": mean,
        "yearly": logs[-1] - logs[0],
        "volatility": volatility,
        "latest_period": selected[-1].year_quarter,
        "feature_version": FEATURE_VERSION,
        "lookback_window": 5,
        "metadata": [
            {
                "source": r.source_name,
                "observed_at": r.observed_at.isoformat(),
                "published_at": r.published_at.isoformat(),
                "period": r.year_quarter,
                "feature_version": FEATURE_VERSION,
            }
            for r in selected
        ],
    }


def resolve_as_of_date(request: GrowthRequest) -> date:
    return request.as_of_date or period_end(request.as_of_period)


def load_feature_snapshot(panel: Panel, request: GrowthRequest):
    return panel.snapshot(request.industry_code, request.as_of_period, resolve_as_of_date(request))


def validate_feature_availability(history: list[Observation], cutoff: date) -> bool:
    return all(r.published_at <= cutoff and r.observed_at <= cutoff for r in history)


def content_version(value: dict) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()[:16]

from __future__ import annotations

import math
import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

PERIOD_RE = re.compile(r"^\d{4}-Q[1-4]$")
AREA_ID_RE = re.compile(r"^\d{7}$")


class Weights(BaseModel):
    demand: float = 35
    competition: float = 25
    stability: float = 20
    affordability: float = 20

    @field_validator("demand", "competition", "stability", "affordability")
    @classmethod
    def validate_weight(cls, value: float) -> float:
        if not math.isfinite(value) or value < 0:
            raise ValueError("가중치는 0 이상의 유한한 수여야 합니다.")
        return value

    @model_validator(mode="after")
    def validate_scale(self) -> Weights:
        total = self.demand + self.competition + self.stability + self.affordability
        if not (math.isclose(total, 1.0, abs_tol=1e-6) or math.isclose(total, 100.0, abs_tol=1e-6)):
            raise ValueError("가중치 합계는 1 또는 100이어야 합니다.")
        return self

    def normalized(self) -> dict[str, float]:
        values = self.model_dump()
        total = sum(values.values())
        return {key: value / total for key, value in values.items()}


class CandidateInput(BaseModel):
    commercial_area_id: str = Field(min_length=7, max_length=7)
    deposit: int | None = Field(default=None, ge=0, le=100_000_000_000)
    monthly_rent: int | None = Field(default=None, ge=0, le=10_000_000_000)

    @field_validator("commercial_area_id")
    @classmethod
    def validate_area_id(cls, value: str) -> str:
        value = value.strip()
        if not AREA_ID_RE.fullmatch(value):
            raise ValueError("상권 ID는 일곱 자리 숫자여야 합니다.")
        return value

    @model_validator(mode="after")
    def validate_rent_pair(self) -> CandidateInput:
        if (self.deposit is None) != (self.monthly_rent is None):
            raise ValueError("보증금과 월세는 둘 다 입력하거나 둘 다 비워야 합니다.")
        return self


class ComparisonRequest(BaseModel):
    industry_code: str = Field(min_length=1, max_length=20)
    year_quarter: str
    total_budget: int = Field(default=1, gt=0, le=1_000_000_000_000)
    candidates: list[CandidateInput] = Field(min_length=3, max_length=7)
    weights: Weights = Field(default_factory=Weights)
    comparison_mode: Literal["automatic", "custom"] = "automatic"
    exclude_cost: bool = False
    user_note: str | None = Field(default=None, max_length=2000)

    @field_validator("industry_code")
    @classmethod
    def validate_industry_code(cls, value: str) -> str:
        value = value.strip().upper()
        if not re.fullmatch(r"[A-Z0-9_-]{2,20}", value):
            raise ValueError("업종 코드는 영문 대문자, 숫자, 하이픈, 밑줄만 허용합니다.")
        return value

    @field_validator("year_quarter")
    @classmethod
    def validate_period(cls, value: str) -> str:
        value = value.strip().upper()
        if not PERIOD_RE.fullmatch(value):
            raise ValueError("분기는 YYYY-QN 형식이어야 합니다.")
        return value

    @field_validator("user_note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None

    @model_validator(mode="after")
    def validate_unique_candidates(self) -> ComparisonRequest:
        ids = [candidate.commercial_area_id for candidate in self.candidates]
        if len(ids) != len(set(ids)):
            raise ValueError("후보 상권은 중복될 수 없습니다.")
        return self


class ActorRequest(BaseModel):
    actor: str = Field(default="local-user", min_length=1, max_length=80)

    @field_validator("actor")
    @classmethod
    def validate_actor(cls, value: str) -> str:
        value = value.strip()
        if not re.fullmatch(r"[0-9A-Za-z가-힣 _.-]+", value):
            raise ValueError("검토자 이름에 허용되지 않은 문자가 있습니다.")
        return value


ComparisonStatus = Literal["draft", "reviewed", "approved"]

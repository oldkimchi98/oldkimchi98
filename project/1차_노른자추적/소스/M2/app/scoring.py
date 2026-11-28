from __future__ import annotations

import math
import statistics
import uuid
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

CALCULATION_VERSION = "candidate-comparison-v2.0.0"
MIN_COVERAGE = 70.0
SEOUL_STORE_SOURCE = "서울시 상권분석서비스(점포-상권)"
SEOUL_STORE_URL = "https://data.seoul.go.kr/dataList/OA-15577/A/1/datasetView.do"
SEOUL_SALES_SOURCE = "서울시 상권분석서비스(추정매출-상권)"
SEOUL_SALES_URL = "https://data.seoul.go.kr/dataList/OA-15572/S/1/datasetView.do"
DEMO_SOURCE = "재현 가능한 합성 데이터(seed-20250924)"


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _evidence_id(candidate_id: str | None, metric: str, period: str) -> str:
    seed = f"{candidate_id or 'request'}:{metric}:{period}:{CALCULATION_VERSION}"
    return "ev-" + uuid.uuid5(uuid.NAMESPACE_URL, seed).hex[:16]


def make_evidence(
    *,
    candidate_id: str | None,
    metric: str,
    value: float,
    unit: str,
    period: str,
    source_name: str,
    source_url: str | None,
    published_at: str,
    is_demo_data: bool,
    derivation: str | None = None,
) -> dict[str, Any]:
    return {
        "evidence_id": _evidence_id(candidate_id, metric, period),
        "commercial_area_id": candidate_id,
        "metric": metric,
        "value": value,
        "unit": unit,
        "reference_period": period,
        "source_name": source_name,
        "source_url": source_url,
        "published_at": published_at,
        "is_demo_data": is_demo_data,
        "derivation": derivation,
    }


def normalize_requested_weights(raw: dict[str, float]) -> dict[str, float]:
    total = sum(raw.values())
    if not (math.isclose(total, 1.0, abs_tol=1e-6) or math.isclose(total, 100.0, abs_tol=1e-6)):
        raise ValueError("가중치 합계는 1 또는 100이어야 합니다.")
    if any(not math.isfinite(value) or value < 0 for value in raw.values()):
        raise ValueError("가중치는 0 이상의 유한한 수여야 합니다.")
    return {key: value / total for key, value in raw.items()}


def _coefficient_of_variation(values: Iterable[float]) -> float | None:
    clean = [float(value) for value in values if value is not None]
    if len(clean) < 2 or statistics.fmean(clean) <= 0:
        return None
    return statistics.pstdev(clean) / statistics.fmean(clean)


def _rank_scores(values: list[float], higher_is_better: bool = True) -> list[float]:
    """동률 평균 순위를 사용한 후보 집합 내 0~100 백분위 점수."""
    if not values:
        return []
    if len(values) == 1:
        return [50.0]
    ordered = sorted((value, index) for index, value in enumerate(values))
    ranks = [0.0] * len(values)
    cursor = 0
    while cursor < len(ordered):
        end = cursor + 1
        while end < len(ordered) and math.isclose(
            ordered[end][0], ordered[cursor][0], rel_tol=1e-12, abs_tol=1e-12
        ):
            end += 1
        average_rank = (cursor + end - 1) / 2
        for _, original_index in ordered[cursor:end]:
            ranks[original_index] = average_rank
        cursor = end
    scores = [rank / (len(values) - 1) * 100 for rank in ranks]
    if not higher_is_better:
        scores = [100 - score for score in scores]
    return [round(score, 2) for score in scores]


def calculate_demand_index(candidates: list[dict[str, Any]]) -> dict[str, float]:
    values = [candidate["derived"]["estimated_sales"] for candidate in candidates]
    return {
        candidate["commercial_area_id"]: score
        for candidate, score in zip(candidates, _rank_scores(values), strict=True)
    }


def calculate_competition_index(candidates: list[dict[str, Any]]) -> dict[str, float] | None:
    if any(candidate["derived"].get("store_pressure") is None for candidate in candidates):
        return None
    store_scores = _rank_scores(
        [candidate["derived"]["store_count"] for candidate in candidates],
        higher_is_better=False,
    )
    pressure_scores = _rank_scores(
        [candidate["derived"]["store_pressure"] for candidate in candidates],
        higher_is_better=False,
    )
    return {
        candidate["commercial_area_id"]: round((store + pressure) / 2, 2)
        for candidate, store, pressure in zip(
            candidates, store_scores, pressure_scores, strict=True
        )
    }


def calculate_stability_index(candidates: list[dict[str, Any]]) -> dict[str, float] | None:
    fields = ("sales_cv", "store_cv", "net_closure_pressure")
    if any(candidate["derived"].get(field) is None for candidate in candidates for field in fields):
        return None
    component_scores = [
        _rank_scores(
            [candidate["derived"][field] for candidate in candidates],
            higher_is_better=False,
        )
        for field in fields
    ]
    return {
        candidate["commercial_area_id"]: round(
            sum(scores[index] for scores in component_scores) / len(fields), 2
        )
        for index, candidate in enumerate(candidates)
    }


def calculate_affordability_index(
    candidates: list[dict[str, Any]], total_budget: int
) -> dict[str, float] | None:
    if any(
        candidate["derived"].get("first_year_occupancy_cost") is None for candidate in candidates
    ):
        return None
    return {
        candidate["commercial_area_id"]: round(
            max(
                0.0,
                min(
                    100.0,
                    (1 - candidate["derived"]["first_year_occupancy_cost"] / total_budget) * 100,
                ),
            ),
            2,
        )
        for candidate in candidates
    }


def analyze_candidate(
    *,
    history: list[dict[str, Any]],
    candidate_input: dict[str, Any],
    requested_period: str,
    data_version: str,
    is_demo_data: bool,
) -> dict[str, Any]:
    candidate_id = candidate_input["commercial_area_id"]
    if not history or history[-1]["year_quarter"] != requested_period:
        return {
            "commercial_area_id": candidate_id,
            "commercial_area_name": "확인되지 않은 후보",
            "area_type_name": None,
            "metrics": {},
            "derived": {},
            "scores": {
                key: None
                for key in ("demand", "competition", "stability", "affordability", "total")
            },
            "data_coverage": 0.0,
            "ranking_status": "excluded",
            "evidence": [],
            "missing_fields": ["estimated_sales", "store_count", "history"],
            "missing_optional_fields": [
                "resident_population",
                "working_population",
                "foot_traffic",
                "transit_score",
                "physical_store_density",
            ],
            "strengths": [],
            "risks": ["요청한 업종·분기에 해당 상권 데이터가 없습니다."],
            "items_to_verify": ["상권 코드와 업종·기준 분기를 다시 확인하세요."],
            "data_quality_issues": ["candidate_not_found"],
            "is_demo_data": is_demo_data,
            "data_version": data_version,
        }

    current = history[-1]
    demo = bool(current.get("is_demo_data", is_demo_data))
    sales_source = DEMO_SOURCE if demo else SEOUL_SALES_SOURCE
    store_source = DEMO_SOURCE if demo else SEOUL_STORE_SOURCE
    sales_url = None if demo else SEOUL_SALES_URL
    store_url = None if demo else SEOUL_STORE_URL
    sales_published = "2026-05-18" if not demo else "2026-09-24"
    store_published = "2026-05-21" if not demo else "2026-09-24"
    evidence: list[dict[str, Any]] = []

    raw_specs = [
        (
            "estimated_sales",
            int(current["estimated_sales"]),
            "KRW/quarter",
            sales_source,
            sales_url,
            sales_published,
        ),
        (
            "store_count",
            int(current["store_count"]),
            "stores",
            store_source,
            store_url,
            store_published,
        ),
        (
            "opening_count",
            int(current["opening_count"]),
            "stores/quarter",
            store_source,
            store_url,
            store_published,
        ),
        (
            "closing_count",
            int(current["closing_count"]),
            "stores/quarter",
            store_source,
            store_url,
            store_published,
        ),
    ]
    if current.get("hinterland_sales") is not None:
        raw_specs.append(
            (
                "hinterland_sales",
                int(current["hinterland_sales"]),
                "KRW/quarter",
                "서울시 상권분석서비스(추정매출-상권배후지)" if not demo else DEMO_SOURCE,
                "https://data.seoul.go.kr/dataList/OA-15573/S/1/datasetView.do"
                if not demo
                else None,
                "2026-05-21" if not demo else "2026-09-24",
            )
        )
    for metric, value, unit, source, url, published in raw_specs:
        evidence.append(
            make_evidence(
                candidate_id=candidate_id,
                metric=metric,
                value=value,
                unit=unit,
                period=requested_period,
                source_name=source,
                source_url=url,
                published_at=published,
                is_demo_data=demo,
            )
        )

    sales_values = [float(row["estimated_sales"]) for row in history]
    store_values = [float(row["store_count"]) for row in history]
    sales = float(current["estimated_sales"])
    stores = int(current["store_count"])
    openings = int(current["opening_count"])
    closings = int(current["closing_count"])
    store_pressure = stores * 100_000_000 / sales if sales > 0 and stores > 0 else None
    sales_cv = _coefficient_of_variation(sales_values)
    store_cv = _coefficient_of_variation(store_values)
    net_closure_pressure = (closings - openings) / stores if stores > 0 else None
    deposit = candidate_input.get("deposit")
    monthly_rent = candidate_input.get("monthly_rent")
    occupancy_cost = (
        deposit + monthly_rent * 12 if deposit is not None and monthly_rent is not None else None
    )

    derived = {
        "estimated_sales": sales,
        "store_count": stores,
        "store_pressure": store_pressure,
        "sales_cv": sales_cv,
        "store_cv": store_cv,
        "net_closure_pressure": net_closure_pressure,
        "first_year_occupancy_cost": occupancy_cost,
    }
    derived_specs = [
        ("store_pressure", store_pressure, "stores/100M_KRW", "점포 수 × 1억원 ÷ 분기 추정매출"),
        ("sales_cv", sales_cv, "ratio", "보유 분기 추정매출의 모집단 변동계수"),
        ("store_cv", store_cv, "ratio", "보유 분기 점포 수의 모집단 변동계수"),
        (
            "net_closure_pressure",
            net_closure_pressure,
            "ratio",
            "(폐업 수 - 개업 수) ÷ 현재 점포 수",
        ),
        ("first_year_occupancy_cost", occupancy_cost, "KRW", "사용자 입력 보증금 + 월세 × 12개월"),
    ]
    for metric, value, unit, derivation in derived_specs:
        if value is None:
            continue
        evidence.append(
            make_evidence(
                candidate_id=candidate_id,
                metric=metric,
                value=round(value, 6) if isinstance(value, float) else value,
                unit=unit,
                period=requested_period,
                source_name="MVP 결정론적 계산",
                source_url=None,
                published_at=_now(),
                is_demo_data=demo,
                derivation=derivation,
            )
        )

    checks = {
        "estimated_sales": sales > 0,
        "store_count": current.get("store_count") is not None,
        "opening_count": current.get("opening_count") is not None,
        "closing_count": current.get("closing_count") is not None,
        "multi_quarter_sales": len(sales_values) >= 2,
        "multi_quarter_store_count": len(store_values) >= 2,
    }
    coverage = round(sum(checks.values()) / len(checks) * 100, 2)
    missing = [field for field, present in checks.items() if not present]
    evidence.append(
        make_evidence(
            candidate_id=candidate_id,
            metric="data_coverage",
            value=coverage,
            unit="percent",
            period=requested_period,
            source_name="MVP 결정론적 계산",
            source_url=None,
            published_at=_now(),
            is_demo_data=demo,
            derivation="확보된 핵심 비교 항목 수 ÷ 여섯 개 핵심 항목 × 백",
        )
    )
    issues: list[str] = []
    risks: list[str] = []
    if stores <= 0:
        issues.append("sales_present_but_store_count_zero")
        risks.append("매출 자료는 있으나 점포 수가 0으로 기록되어 경쟁 지표를 계산할 수 없습니다.")
    if len(history) < 2:
        risks.append("여러 분기 추세가 없어 안정성 점수를 계산할 수 없습니다.")
    if occupancy_cost is None:
        risks.append("보증금·월세가 없어 비용 적합도는 비교에서 제외됩니다.")
    status = "ranked" if coverage >= MIN_COVERAGE and sales > 0 else "insufficient_data"
    if status != "ranked":
        risks.append("핵심 데이터 충족도가 기준 미만이어서 종합 순위를 보류합니다.")

    return {
        "commercial_area_id": candidate_id,
        "commercial_area_name": current["commercial_area_name"],
        "area_type_name": current.get("area_type_name"),
        "metrics": {
            "estimated_sales": int(sales),
            "store_count": stores,
            "opening_count": openings,
            "closing_count": closings,
            "hinterland_sales": current.get("hinterland_sales"),
            "history_quarters": len(history),
        },
        "derived": derived,
        "scores": {
            key: None for key in ("demand", "competition", "stability", "affordability", "total")
        },
        "score_evidence": {},
        "data_coverage": coverage,
        "ranking_status": status,
        "evidence": evidence,
        "missing_fields": missing,
        "missing_optional_fields": [
            "resident_population",
            "working_population",
            "foot_traffic",
            "transit_score",
            "physical_store_density",
        ],
        "strengths": [],
        "risks": risks,
        "items_to_verify": [
            "실제 유동인구와 목표 고객층 비중",
            "실제 보증금·월세·관리비·권리금",
            "점포 가시성·접근성·영업 제한",
        ],
        "data_quality_issues": issues,
        "is_demo_data": demo,
        "data_version": data_version,
    }


def _score_evidence(
    candidate: dict[str, Any], metric: str, value: float, period: str
) -> dict[str, Any]:
    return make_evidence(
        candidate_id=candidate["commercial_area_id"],
        metric=metric,
        value=round(value, 2),
        unit="score/100",
        period=period,
        source_name="MVP 결정론적 계산",
        source_url=None,
        published_at=_now(),
        is_demo_data=candidate["is_demo_data"],
        derivation="후보 집합 내 동률 평균 백분위와 명시된 가중치 적용",
    )


def compare_candidates(
    candidate_results: list[dict[str, Any]],
    requested_weights: dict[str, float],
    total_budget: int,
    period: str,
    reference_candidates: list[dict[str, Any]] | None = None,
    comparison_mode: str = "custom",
    exclude_cost: bool = False,
) -> dict[str, Any]:
    for c in candidate_results:
        cost = c["derived"].get("first_year_occupancy_cost")
        c["cost_assessment"] = {
            "first_year_occupancy_cost": cost,
            "total_budget": total_budget,
            "status": "미확인"
            if cost is None
            else (
                "입력 점유비용이 예산 이내" if cost <= total_budget else "입력 점유비용이 예산 초과"
            ),
            "limitation": "보증금과 월세 12개월만 비교; 시설비·운전자금·관리비·권리금 제외",
        }
    ranked = [
        candidate for candidate in candidate_results if candidate["ranking_status"] == "ranked"
    ]
    dimension_scores: dict[str, dict[str, float] | None] = {
        "demand": calculate_demand_index(ranked) if ranked else None,
        "competition": calculate_competition_index(ranked) if ranked else None,
        "stability": calculate_stability_index(ranked) if ranked else None,
        "affordability": calculate_affordability_index(ranked, total_budget) if ranked else None,
    }
    if exclude_cost:
        dimension_scores["affordability"] = None
        requested_weights["affordability"] = 0
        for c in candidate_results:
            c["risks"] = [r for r in c["risks"] if "비용 적합도" not in r]
            c["items_to_verify"] = [r for r in c["items_to_verify"] if "보증금" not in r]
    benchmark_context = None
    if reference_candidates is not None:
        from app.benchmarks import profiles

        benchmark_scores, benchmark_context = profiles(
            candidate_results, reference_candidates, period
        )
        for name, scores in benchmark_scores.items():
            dimension_scores[name] = (
                scores
                if ranked and all(c["commercial_area_id"] in scores for c in ranked)
                else None
            )
        if comparison_mode == "automatic":
            requested_weights = {
                "demand": 1 / 3,
                "competition": 1 / 3,
                "stability": 1 / 3,
                "affordability": 0.0,
            }
    available = [
        name
        for name, scores in dimension_scores.items()
        if scores is not None and (comparison_mode != "automatic" or name != "affordability")
    ]
    available_weight = sum(requested_weights[name] for name in available)
    effective = {
        name: (
            requested_weights[name] / available_weight
            if name in available and available_weight > 0
            else 0.0
        )
        for name in requested_weights
    }

    for candidate in ranked:
        candidate_id = candidate["commercial_area_id"]
        for dimension, scores in dimension_scores.items():
            if scores is None:
                continue
            score = scores[candidate_id]
            candidate["scores"][dimension] = score
            ev = _score_evidence(candidate, f"{dimension}_score", score, period)
            candidate["evidence"].append(ev)
            candidate["score_evidence"][dimension] = ev["evidence_id"]
        total = (
            round(sum(candidate["scores"][name] * effective[name] for name in available), 2)
            if available_weight > 0
            else None
        )
        candidate["scores"]["total"] = total
        if total is not None:
            ev = _score_evidence(candidate, "total_score", total, period)
            ev["derivation"] = "사용 가능 차원의 점수 × 유효 가중치 합계; 창업 성공확률이 아님"
            candidate["evidence"].append(ev)
            candidate["score_evidence"]["total"] = ev["evidence_id"]
        if reference_candidates is not None:
            for ev in candidate["evidence"]:
                if ev["metric"].endswith("_score"):
                    ev["derivation"] = (
                        "동일 업종·동일 분기 전체 상권 기준; 수요는 점포당 매출 백분위, 경쟁은 점포 수·매출 대비 점포 수 역백분위 평균, 안정성은 폐업 비율·연속 분기 변동 역백분위 평균. 종합은 명시된 유효 비중의 참고 요약."
                    )
        demand = candidate["scores"].get("demand")
        competition = candidate["scores"].get("competition")
        stability = candidate["scores"].get("stability")
        affordability = candidate["scores"].get("affordability")
        if demand is not None and demand >= 67:
            candidate["strengths"].append(
                "동일 업종·동일 분기 비교 집단 중 수요 지표가 상대적으로 높습니다."
            )
        if competition is not None and competition >= 67:
            candidate["strengths"].append(
                "수요 대비 경쟁 부담이 동일 업종·동일 분기 비교 집단 중 상대적으로 낮습니다."
            )
        if stability is not None and stability >= 67:
            candidate["strengths"].append("보유 분기에서 매출·점포 변동이 비교적 안정적입니다.")
        if affordability is not None and affordability >= 67:
            candidate["strengths"].append("입력한 첫해 점유비용이 총예산에 상대적으로 잘 맞습니다.")
        if demand is not None and demand <= 33:
            candidate["risks"].append(
                "동일 업종·동일 분기 비교 집단 중 수요 지표가 상대적으로 낮습니다."
            )
        if competition is not None and competition <= 33:
            candidate["risks"].append("수요 대비 경쟁 부담을 현장에서 우선 확인해야 합니다.")
        if stability is not None and stability <= 33:
            candidate["risks"].append("분기 변동성과 개·폐업 흐름을 추가 확인해야 합니다.")
        if affordability is not None and affordability <= 33:
            candidate["risks"].append("입력한 첫해 점유비용의 예산 부담이 큽니다.")

    sortable = [candidate for candidate in ranked if candidate["scores"]["total"] is not None]
    sortable.sort(
        key=lambda candidate: (
            -candidate["scores"]["total"],
            -candidate["data_coverage"],
            -(candidate["scores"].get("demand") or 0),
            candidate["commercial_area_id"],
        )
    )
    priority: list[dict[str, Any]] = []
    last_total: float | None = None
    current_rank = 0
    for index, candidate in enumerate(sortable, start=1):
        total = candidate["scores"]["total"]
        if last_total is None or not math.isclose(total, last_total, abs_tol=0.005):
            current_rank = index
        priority.append(
            {
                "rank": current_rank,
                "commercial_area_id": candidate["commercial_area_id"],
                "commercial_area_name": candidate["commercial_area_name"],
                "total_score": total,
                "evidence_id": candidate["score_evidence"]["total"],
                "label": "우선 현장조사 후보",
            }
        )
        last_total = total

    if reference_candidates is not None:
        for candidate in candidate_results:
            candidate["strengths"] = candidate.get("profile", {}).get("labels", [])
    return {
        "benchmark_context": benchmark_context,
        "comparison_mode": comparison_mode,
        "cost_excluded": exclude_cost,
        "candidates": candidate_results,
        "weights": {
            "requested": {key: round(value, 6) for key, value in requested_weights.items()},
            "effective": {key: round(value, 6) for key, value in effective.items()},
        },
        "available_dimensions": available,
        "field_visit_priority": priority,
        "ranking_held": len(priority) < 3,
    }


def create_field_visit_checklist() -> dict[str, list[str]]:
    return {
        "data_confirmed": [
            "기준 분기의 상권·업종별 추정매출",
            "기준 분기의 점포·개업·폐업 수",
            "보유 분기의 매출 및 점포 변동",
        ],
        "field_required": [
            "시간대별 실제 유동인구",
            "목표 고객층의 실제 비중",
            "점포 가시성",
            "도보 접근성",
            "대중교통 접근성",
            "주차 가능 여부",
            "배달 접근성",
            "인근 경쟁점의 영업 상태",
            "공실 점포",
            "실제 보증금·월세·관리비",
            "권리금",
            "소음·악취·민원 가능성",
            "영업시간 제한",
            "건물 용도와 인허가",
            "향후 개발·공사 계획",
        ],
    }

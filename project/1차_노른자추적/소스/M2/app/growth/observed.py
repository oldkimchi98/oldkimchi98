"""Real named candidate screening; no unsupported next-quarter forecast."""

import asyncio

from app.benchmarks import enrich
from app.growth.data import period_index, period_name
from app.scoring import analyze_candidate, compare_candidates


class ObservedCatalog:
    is_demo_data = False
    rows = (True,)

    def __init__(self, adapter):
        self.adapter = adapter
        self.data_version = adapter.data_version

    def catalog(self):
        if hasattr(self, "_catalog"):
            return self._catalog
        import json
        import sqlite3

        names = set()
        with sqlite3.connect(self.adapter.path.with_name("comparison_context.sqlite3")) as con:
            for (payload,) in con.execute("SELECT payload FROM context"):
                name = json.loads(payload).get("district_name")
                if name:
                    names.add(name)
        self._catalog = {
            "industries": self.adapter.industries(),
            "regions": [{"code": n, "name": n} for n in sorted(names)],
            "periods": self.adapter.periods(),
        }
        return self._catalog


async def run_observed(adapter, request, run_id):
    industry = request["industry_code"]
    period = request["as_of_period"]
    histories = await asyncio.to_thread(adapter.load_reference_histories, industry, period)
    peers = []
    for area, history in histories.items():
        c = analyze_candidate(
            history=history,
            candidate_input={"commercial_area_id": area},
            requested_period=period,
            data_version=adapter.data_version,
            is_demo_data=False,
        )
        enrich(c, history)
        peers.append(c)
    weights = {"demand": 1 / 3, "competition": 1 / 3, "stability": 1 / 3, "affordability": 0}
    from app.benchmarks import profiles

    dimensions, _ = profiles(peers, peers, period)
    valid = [
        c
        for c in peers
        if c["ranking_status"] == "ranked"
        and all(
            c["commercial_area_id"] in dimensions[k] for k in ("demand", "competition", "stability")
        )
    ]
    result = compare_candidates(
        valid,
        weights,
        1,
        period,
        reference_candidates=peers,
        comparison_mode="automatic",
        exclude_cost=True,
    )
    names = {i["code"]: i["name"] for i in adapter.industries(period)}
    requested_regions = set(request.get("regions", []))
    excluded = set(request.get("excluded_regions", []))
    valid_ids = {c["commercial_area_id"] for c in valid}
    eligible = []
    for c in peers:
        district = c.get("location", {}).get("district_name") or "지역 미확인"
        reasons = []
        if requested_regions and district not in requested_regions:
            continue
        if district in excluded:
            continue
        if c["data_coverage"] / 100 < request["min_data_coverage"]:
            reasons.append("요청한 데이터 충족도 미달")
        if (
            request.get("max_competition") is not None
            and c["metrics"].get("store_count", 0) > request["max_competition"]
        ):
            reasons.append("동일 업종 점포 수 상한 초과")
        if c["commercial_area_id"] not in valid_ids or c["scores"]["total"] is None:
            reasons.append("비교 지표 부족")
        if request["risk_preference"] == "low" and (c["derived"].get("sales_cv") or 0) > 0.5:
            reasons.append("최근 매출 변동계수 0.5 초과; 낮은 변동 선호 조건")
        c["district_name"] = district
        c["screening_reasons"] = reasons
        eligible.append(c)
    eligible.sort(
        key=lambda c: (
            bool(c["screening_reasons"]),
            -(c["scores"]["total"] or 0),
            c["commercial_area_id"],
        )
    )
    selectable = [c for c in eligible if not c["screening_reasons"]]
    selected_ids = {
        c["commercial_area_id"]: i + 1
        for i, c in enumerate(selectable[: request["candidate_count"]])
    }
    candidates = []
    for c in eligible:
        cid = c["commercial_area_id"]
        history = histories[cid]
        candidates.append(
            {
                **c,
                "rank": selected_ids.get(cid),
                "selected": cid in selected_ids,
                "industry": {"code": industry, "name": names[industry]},
                "latest_observed_period": period,
                "as_of_period": period,
                "as_of_date": None,
                "target_period": period_name(period_index(period) + 1),
                "forecast": {"value": None, "direction": "미래 예측 미제공"},
                "current_metrics": c["metrics"],
                "data_coverage": c["data_coverage"] / 100,
                "exclusion_reasons": c["screening_reasons"],
                "selection_reasons": c["profile"]["labels"]
                or ["현재 매출 기회·경쟁 여건·운영 안정성의 동일 비중 비교"],
                "risk_factors": c["risks"] + ["다음 분기 성장 예측은 미검증·미제공"],
                "requested_weights": {"demand": 1 / 3, "competition": 1 / 3, "stability": 1 / 3},
                "effective_weights": result["weights"]["effective"],
                "past_trend": [
                    {
                        "period": r["year_quarter"],
                        "estimated_sales": r["estimated_sales"],
                        "published_at": "원천 공개일 미확인",
                    }
                    for r in history
                ],
                "historical_analogs": [],
                "field_checks": c["items_to_verify"],
                "evidence": [
                    {**e, "path": e["metric"], "period": e.get("reference_period", period)}
                    for e in c["evidence"]
                ],
            }
        )
    # Return selected and a bounded set of excluded candidates, with full pool counts disclosed.
    selected = [c for c in candidates if c["selected"]]
    others = [c for c in candidates if not c["selected"]][:50]
    report = [
        "# 실제 상권 현장조사 후보 발굴",
        "",
        f"업종: {names[industry]} / 기준: {period}",
        "실제 관측 자료의 후보 선별입니다. 다음 분기 성장률·성공확률을 예측하지 않습니다.",
        "세 지표는 동일 업종의 서울 전체 유효 상권을 기준으로 비교합니다. 종합은 동일 비중입니다.",
        "원천 공개일과 과거 경계 일관성은 별도 확인이 필요합니다. 비용은 이번 선별에 포함하지 않습니다.",
        "",
    ]
    for c in selected:
        report.extend(
            [
                f"## {c['rank']}. {c['commercial_area_name']} — {c['district_name']}",
                f"관측 비교 점수: {c['scores']['total']} / 100",
                "특성: " + " · ".join(c["selection_reasons"]),
                "| 지표 | 실제 값 | 중앙값 | 유리한 방향 백분위 | 유효 표본 |",
                "|---|---|---|---|---|",
            ]
        )
        for b in c["benchmarks"]:
            report.append(
                f"| {b['label']} | {b['value']} | {b['median']} | {b['percentile']} | {b['sample_size']} |"
            )
        report.extend(
            "근거: " + e["evidence_id"] + " / " + e["path"] + " / " + str(e["value"])
            for e in c["evidence"]
        )
    return {
        "result": {
            "run_id": run_id,
            "comparison_id": run_id,
            "execution_status": "completed",
            "mode": "real_observed_screening",
            "calculation_version": "observed-screening-v1.0.0",
            "is_demo_data": False,
            "industry": {"code": industry, "name": names[industry]},
            "reference_period": period,
            "as_of_period": period,
            "data_version": adapter.data_version,
            "benchmark_context": result["benchmark_context"],
            "candidates": selected + others,
            "pool_count": len(histories),
            "regional_pool_count": len(eligible),
            "selected_count": len(selected),
            "selection_policy": "현재 관측" + " 세 지표 동일 비중; 미래 성장 가중치 미사용",
            "service_metrics": {},
            "llm": {"status": "not_used"},
            "limitations": ["미래 성장 예측 미제공", "공개 시점·경계 완전 검증 미완료"],
        },
        "report_markdown": "\n".join(report),
    }

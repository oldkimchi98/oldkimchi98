"""Deterministic full-universe benchmarks and plain-language candidate profiles."""

import math
import statistics

from app.scoring import _now, _rank_scores, make_evidence

# Scores are descriptive percentiles, never future probabilities.
SPECS = [
    ("estimated_sales", "업종 총 추정매출", "원", True, "수요", "해당 분기의 공개 추정매출"),
    (
        "sales_per_store",
        "점포당 추정매출",
        "원/점포",
        True,
        "수요",
        "추정매출 ÷ 동일 업종 점포 수; 개별 점포의 실제 매출이 아님",
    ),
    (
        "sales_yoy",
        "전년 동기 매출 변화",
        "%",
        True,
        "수요",
        "(현재 추정매출 ÷ 전년 동일 분기 추정매출 - 1) × 100",
    ),
    (
        "foot_traffic",
        "유동인구 지표",
        "원자료 집계 단위",
        True,
        "입지",
        "같은 분기 원자료 총 유동인구; 고유 고객 수와 다름",
    ),
    ("resident_population", "상주인구", "명", True, "입지", "같은 분기 상권 내 상주인구"),
    ("working_population", "직장인구", "명", True, "입지", "같은 분기 상권 내 직장인구"),
    (
        "store_count",
        "동일 업종 점포 수",
        "개",
        False,
        "경쟁",
        "동일 업종 점포 수; 적어도 수요가 약할 수 있음",
    ),
    (
        "store_pressure",
        "매출 대비 점포 수",
        "개/추정매출 1억원",
        False,
        "경쟁",
        "점포 수 × 1억원 ÷ 추정매출",
    ),
    (
        "store_density",
        "동일 업종 점포 밀도",
        "개/km²",
        False,
        "경쟁",
        "점포 수 ÷ 영역 면적(m²) × 1,000,000",
    ),
    (
        "franchise_share",
        "프랜차이즈 비중",
        "%",
        False,
        "경쟁",
        "프랜차이즈 점포 수 ÷ 동일 업종 점포 수 × 100; 해석 참고용",
    ),
    (
        "store_yoy",
        "전년 동기 점포 수 변화",
        "%",
        False,
        "경쟁",
        "(현재 점포 수 ÷ 전년 동일 분기 점포 수 - 1) × 100",
    ),
    (
        "closing_rate",
        "폐업 비율",
        "%",
        False,
        "안정성",
        "당분기 폐업 수 ÷ 현재 동일 업종 점포 수 × 100; 공식 폐업률의 분모와 다를 수 있음",
    ),
    (
        "opening_rate",
        "개업 비율",
        "%",
        True,
        "안정성",
        "당분기 개업 수 ÷ 현재 동일 업종 점포 수 × 100",
    ),
    (
        "net_store_change",
        "개업·폐업 순증감",
        "개",
        True,
        "안정성",
        "당분기 개업 수 - 폐업 수; 점포 재고 증감과 다를 수 있음",
    ),
    (
        "sales_cv",
        "최근 매출 변동계수",
        "비율",
        False,
        "안정성",
        "최근 연속 최대 4개 분기의 모집단 표준편차 ÷ 평균; 계절성도 포함",
    ),
    (
        "store_cv",
        "최근 점포 수 변동계수",
        "비율",
        False,
        "안정성",
        "최근 연속 최대 4개 분기의 모집단 표준편차 ÷ 평균",
    ),
    (
        "operating_months",
        "운영 점포 평균 영업기간",
        "개월",
        True,
        "입지",
        "상권 전체 업종의 평균 영업기간; 선택 업종의 생존확률이 아님",
    ),
    ("facility_count", "집객시설 수", "개", True, "입지", "같은 분기 상권의 원자료 집객시설 수"),
    ("subway_count", "지하철역 수", "개", True, "입지", "같은 분기 상권의 원자료 지하철역 수"),
    (
        "bus_stop_count",
        "버스 정거장 수",
        "개",
        True,
        "입지",
        "같은 분기 상권의 원자료 버스 정거장 수",
    ),
]
SOURCE = "https://drive.google.com/drive/folders/1ar0zRSeYd_qMuZF4VinT5ao0Mxh82Yej"


SALES_SOURCE = {
    "name": "서울시 상권분석서비스(추정매출-상권)",
    "url": "https://data.seoul.go.kr/dataList/OA-15572/S/1/datasetView.do",
}
STORE_SOURCE = {
    "name": "서울시 상권분석서비스(점포-상권)",
    "url": "https://data.seoul.go.kr/dataList/OA-15577/A/1/datasetView.do",
}
TEAM_SOURCE = {
    "name": "팀 보유 dataset_features.csv의 선택 원천 항목",
    "url": "https://drive.google.com/file/d/1N_i8q71mntabWGtHsWA-q5lFTmqop4GO/view",
}
WORK_SOURCE = {
    "name": "서울시 상권분석서비스(직장인구-상권)",
    "url": "https://drive.google.com/file/d/1n_iHpitcTCKfvgC7xcO9xMAHtRK2F59B/view",
}
FACILITY_SOURCE = {
    "name": "서울시 상권분석서비스(집객시설-상권)",
    "url": "https://drive.google.com/file/d/1DE_nj_LkT7TA4Qps6fvW65_3QbxIp9AV/view",
}


def sources_for(key):
    if key in ["estimated_sales", "sales_yoy", "sales_cv"]:
        return [SALES_SOURCE, TEAM_SOURCE] if key != "estimated_sales" else [SALES_SOURCE]
    if key in ["sales_per_store", "store_pressure"]:
        return [SALES_SOURCE, STORE_SOURCE]
    if key == "store_density":
        return [STORE_SOURCE, TEAM_SOURCE]
    if key == "working_population":
        return [WORK_SOURCE]
    if key in ["facility_count", "subway_count", "bus_stop_count"]:
        return [FACILITY_SOURCE]
    if key in [
        "store_count",
        "franchise_share",
        "store_yoy",
        "closing_rate",
        "opening_rate",
        "net_store_change",
        "store_cv",
    ]:
        return [STORE_SOURCE, TEAM_SOURCE]
    return [TEAM_SOURCE]


def enrich(candidate, history):
    if not history or not candidate["derived"]:
        return
    current = history[-1]
    d = candidate["derived"]
    period = current["year_quarter"]
    idx = lambda p: int(p[:4]) * 4 + int(p[-1])
    tail = []
    for r in reversed(history):
        if idx(r["year_quarter"]) != idx(period) - len(tail) or len(tail) >= 4:
            break
        tail.append(r)
    for field, key in [("sales_cv", "estimated_sales"), ("store_cv", "store_count")]:
        values = [r[key] for r in tail if r.get(key) is not None]
        d[field] = (
            statistics.pstdev(values) / statistics.fmean(values)
            if len(values) >= 2 and statistics.fmean(values) > 0
            else None
        )
    d["history_count"] = len(tail)
    candidate["evidence"] = [
        e
        for e in candidate["evidence"]
        if e["metric"] not in ["sales_cv", "store_cv"] or d.get(e["metric"]) is not None
    ]
    for e in candidate["evidence"]:
        if e["metric"] in ["sales_cv", "store_cv"]:
            e["value"] = round(d[e["metric"]], 6)
            e["derivation"] = "최근 연속 최대 네 분기의 모집단 표준편차 ÷ 평균"

    stores = d["store_count"]
    sales = d["estimated_sales"]
    d["sales_per_store"] = sales / stores if stores > 0 else None
    for field in [
        "foot_traffic",
        "resident_population",
        "working_population",
        "area_m2",
        "operating_months",
        "facility_count",
        "subway_count",
        "bus_stop_count",
    ]:
        d[field] = current.get(field)
    d["store_density"] = (
        stores / d["area_m2"] * 1e6 if d.get("area_m2") and d["area_m2"] > 0 else None
    )
    d["franchise_share"] = (
        current["franchise_count"] / stores * 100
        if current.get("franchise_count") is not None and stores > 0
        else None
    )
    d["closing_rate"] = current["closing_count"] / stores * 100 if stores > 0 else None
    d["opening_rate"] = current["opening_count"] / stores * 100 if stores > 0 else None
    d["net_store_change"] = current["opening_count"] - current["closing_count"]
    previous = next((r for r in history if idx(r["year_quarter"]) == idx(period) - 4), None)
    for field, key in [("sales_yoy", "estimated_sales"), ("store_yoy", "store_count")]:
        d[field] = (
            (current[key] / previous[key] - 1) * 100
            if previous and previous.get(key, 0) > 0
            else None
        )
    candidate["location"] = {
        key: current.get(key) for key in ["district_name", "latitude", "longitude", "change_label"]
    }
    candidate["missing_optional_fields"] = [
        k
        for k in [
            "resident_population",
            "working_population",
            "foot_traffic",
            "store_density",
            "facility_count",
        ]
        if d.get(k) is None
    ]
    candidate["metrics"]["history_quarters"] = len(tail)
    if len(tail) < 4:
        candidate["risks"].append("최근 연속 네 분기가 부족해 안정성 특성 판정을 보류합니다.")
    if stores < 5:
        candidate["risks"].append(
            "점포가 다섯 개 미만으로 비율이 크게 변할 수 있어 긍정 특성 판정을 보류합니다."
        )
    if d.get("sales_yoy") is None:
        candidate["items_to_verify"].append("전년 동기 매출 비교 자료 미확인")


def profiles(candidates, peers, period):
    pool = [
        p
        for p in peers
        if p.get("derived")
        and p["derived"].get("estimated_sales", 0) > 0
        and p["derived"].get("store_count", 0) > 0
    ]
    tables = {}
    maps = {}
    counts = {}
    for key, label, unit, higher, group, formula in SPECS:
        valid = [
            p
            for p in pool
            if isinstance(p["derived"].get(key), (int, float)) and math.isfinite(p["derived"][key])
        ]
        values = [p["derived"][key] for p in valid]
        counts[key] = len(values)
        tables[key] = statistics.median(values) if values else None
        maps[key] = {
            p["commercial_area_id"]: pct
            for p, pct in zip(valid, _rank_scores(values, higher), strict=True)
        }
    dimensions = {
        "demand": ["sales_per_store"],
        "competition": ["store_count", "store_pressure"],
        "stability": ["closing_rate", "sales_cv", "store_cv"],
    }
    results = {dimension: {} for dimension in dimensions}
    for c in candidates:
        c["benchmarks"] = []
        cid = c["commercial_area_id"]
        d = c["derived"]
        for key, label, unit, higher, group, formula in SPECS:
            value = d.get(key)
            median = tables[key]
            pct = maps[key].get(cid)
            evs = {}
            for kind, val, u in [
                ("value", value, unit),
                ("median", median, unit),
                ("percentile", pct, "score/100"),
                ("sample_size", counts[key], "상권"),
            ]:
                if val is None:
                    continue
                ev = make_evidence(
                    candidate_id=cid,
                    metric=f"benchmark_{key}_{kind}",
                    value=round(val, 6),
                    unit=u,
                    period=period,
                    source_name="보유자료 기반 결정론적 계산",
                    source_url=SOURCE if not c["is_demo_data"] else None,
                    published_at=_now(),
                    is_demo_data=c["is_demo_data"],
                    derivation=formula
                    if kind == "value"
                    else "동일 업종·동일 분기의 유효값을 가진 전체 상권; 동률 평균 순위",
                )
                c["evidence"].append(ev)
                evs[kind] = ev["evidence_id"]
            c["benchmarks"].append(
                {
                    "sources": sources_for(key)
                    if not c["is_demo_data"]
                    else [{"name": "명시적 합성 데모", "url": None}],
                    "reference_period": period,
                    "key": key,
                    "label": label,
                    "value": value,
                    "unit": unit,
                    "median": median,
                    "percentile": pct,
                    "sample_size": counts[key],
                    "higher_is_better": higher,
                    "group": group,
                    "formula": formula,
                    "evidence_ids": evs,
                    "status": "available" if value is not None else "missing",
                }
            )
        for dimension, keys in dimensions.items():
            scores = [maps[k].get(cid) for k in keys]
            # Common comparable dimensions, not success weights.
            val = round(statistics.fmean(scores), 2) if all(x is not None for x in scores) else None
            if val is not None:
                results[dimension][cid] = val
        labels = []
        notes = []
        eligible = d.get("store_count", 0) >= 5 and counts["sales_per_store"] >= 20
        if eligible and results["demand"].get(cid, 0) >= 75:
            labels.append("수요가 강한 후보")
        if eligible and results["competition"].get(cid, 0) >= 75:
            if results["demand"].get(cid, 0) >= 40:
                labels.append("경쟁 부담이 낮은 후보")
            else:
                notes.append("경쟁 부담은 낮지만 점포당 매출 기준 수요도 약합니다.")
        if (
            eligible
            and d.get("history_count", 0) >= 4
            and min(counts[k] for k in dimensions["stability"]) >= 20
            and results["stability"].get(cid, 0) >= 75
        ):
            labels.append("안정성이 좋은 후보")
        allscores = [results[k].get(cid) for k in dimensions]
        if (
            eligible
            and d.get("history_count", 0) >= 4
            and min(counts[k] for k in dimensions["stability"]) >= 20
            and all(v is not None and v >= 40 for v in allscores)
        ):
            labels.append("균형 후보")
        if not eligible:
            notes.append("비교 상권이 스무 곳 미만이거나 점포가 다섯 개 미만으로 특성 판정 제한")
        c["profile"] = {
            "labels": labels,
            "notes": notes,
            "criteria": "수요: 점포당 매출 백분위 75 이상. 경쟁: 점포 수·매출 대비 점포 수 역백분위 평균 75 이상이며 수요 40 이상. 안정성: 폐업 비율·매출 및 점포 변동 역백분위 평균 75 이상. 균형: 세 차원 모두 40 이상. 표본 20 이상·점포 5 이상, 안정성·균형은 연속 4분기 필요. 설명용 정책이며 성공확률이 아님.",
        }
    return results, {
        "scope": "합성 전체 상권"
        if candidates and candidates[0]["is_demo_data"]
        else "매출·점포 자료가 연결된 서울 전체 상권",
        "reference_period": period,
        "universe_count": len(peers),
        "eligible_count": len(pool),
        "metric_sample_sizes": counts,
        "percentile_definition": "유리한 방향의 동률 평균 순위 ÷ (유효 상권 수 - 1) × 100; 한 곳이면 50",
        "publication_status": "원천별 공개일 미확인; 관측 자료의 사후 비교",
        "source_url": SOURCE,
    }

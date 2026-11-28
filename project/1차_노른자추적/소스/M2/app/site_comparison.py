"""Descriptive analogues; industry outcomes are never transferred to targets."""
import math


def attach_analogues(candidates, references):
    keys = ["resident_population", "working_population", "foot_traffic", "facility_count", "bus_stop_count", "subway_count"]
    pools = {key: [r["derived"][key] for r in references if r.get("derived", {}).get(key) is not None] for key in keys}

    def rank(value, pool):
        return (sum(v < value for v in pool) + .5 * sum(v == value for v in pool)) / len(pool)

    for candidate in candidates:
        if not candidate.get("site_review"):
            continue
        if candidate.get("ranking_status") != "excluded":
            candidate["analogue_review"] = {"available": True, "message": "이 후보는 해당 업종 자료가 있습니다. 아래 실제 관측 매출·경쟁·안정성 비교를 함께 확인하세요.", "peers": []}
            continue
        metrics = {m["key"]: m for m in candidate["site_review"]["metrics"]}
        peers = []
        for ref in references:
            if ref["commercial_area_id"] == candidate["commercial_area_id"]:
                continue
            common = [k for k in keys if metrics[k]["value"] is not None and ref.get("derived", {}).get(k) is not None and len(pools[k]) >= 5]
            if len(common) < 3:
                continue
            differences = [abs(rank(metrics[k]["value"], pools[k]) - rank(ref["derived"][k], pools[k])) for k in common]
            distance = sum(differences) / len(common)
            if distance > .2:
                continue
            peers.append({"id": ref["commercial_area_id"], "name": ref["commercial_area_name"], "distance": round(distance, 4), "shared_count": len(common), "same_type": ref.get("area_type_name") == candidate.get("area_type_name"), "sales_per_store": ref["derived"].get("sales_per_store"), "store_count": ref["derived"].get("store_count"), "closing_rate": ref["derived"].get("closing_rate"), "differences": [{"label": metrics[k]["label"], "target": metrics[k]["value"], "peer": ref["derived"][k], "unit": metrics[k]["unit"]} for k in common]})
        peers.sort(key=lambda p: (not p["same_type"], p["distance"], p["id"]))
        candidate["analogue_review"] = {"available": bool(peers), "message": "유사 상권의 실적은 참고 관측값이며 이 후보의 예상 매출이나 창업 적합 판정이 아닙니다." if peers else "공통 지표가 충분하고 규모가 비슷한 기존 업종 상권을 찾지 못했습니다. 유사 상권 판단을 보류합니다.", "method": "같은 업종·분기에서 공통 인구·시설 지표 3개 이상, 지표별 규모 백분위 차이 평균 20%p 이하. 같은 상권 유형을 우선해 가까운 최대 3곳을 표시합니다. 매출로 유사성을 선정하지 않습니다.", "peers": peers[:3]}


def attach_location_scores(candidates):
    """Descriptive size index; missing inputs never become zero scores."""
    weights = {"resident_population": .30, "working_population": .20,
               "foot_traffic": .30, "facility_count": .20}
    for candidate in candidates:
        metrics = {m["key"]: m for m in candidate.get("site_review", {}).get("metrics", [])}
        parts = [{"key": key, "label": metrics.get(key, {}).get("label", key),
                  "weight": weight, "percentile": metrics.get(key, {}).get("percentile"),
                  "sample_size": metrics.get(key, {}).get("sample_size", 0)}
                 for key, weight in weights.items()]
        complete = all(p["percentile"] is not None for p in parts)
        value = round(sum(p["percentile"] * p["weight"] for p in parts), 1) if complete else None
        candidate["location_score"] = {"value": value, "rank": None, "parts": parts,
            "missing": [p["label"] for p in parts if p["percentile"] is None],
            "label": "入地規模参考点"}
    values = [c["location_score"]["value"] for c in candidates if c["location_score"]["value"] is not None]
    for candidate in candidates:
        entry = candidate["location_score"]
        entry["label"] = "입지 규모 참고 점수"
        if entry["value"] is not None:
            entry["rank"] = 1 + sum(value > entry["value"] for value in values)

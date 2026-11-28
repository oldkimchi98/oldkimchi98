"""Explore observed location scale, without assigning industry performance."""
import json
import sqlite3
from fastapi import HTTPException, Query


def install_new_sites(app, adapter):
    @app.get("/api/v1/new-site-candidates")
    def explore(industry_code: str, period: str, district: str = "", criterion: str = "resident_population", count: int = Query(5, ge=1, le=30)):
        labels = {"resident_population": "상주인구", "working_population": "직장인구", "foot_traffic": "유동인구", "facility_count": "집객시설"}
        if criterion not in labels or period not in adapter.periods():
            raise HTTPException(422, "탐색 기준·분기를 확인하세요.")
        names = {i["code"]: i["name"] for i in adapter.industries(period)}
        if industry_code not in names or not hasattr(adapter, "path"):
            raise HTTPException(422, "업종 또는 보유 입지 자료를 확인하세요.")
        path = adapter.path.with_name("comparison_context.sqlite3")
        if not path.exists():
            raise HTTPException(503, "보유 입지 자료가 없습니다.")
        with sqlite3.connect(adapter.path) as con:
            areas = {a: (name, kind) for a, name, kind in con.execute("SELECT commercial_area_id,commercial_area_name,area_type_name FROM commercial_area_metrics WHERE year_quarter=? GROUP BY commercial_area_id", (period,))}
            available = {r[0] for r in con.execute("SELECT commercial_area_id FROM commercial_area_metrics WHERE year_quarter=? AND industry_code=?", (period, industry_code))}
        context = {}
        with sqlite3.connect(path) as con:
            for area, payload in con.execute("SELECT area,payload FROM context WHERE period=?", (period,)):
                context.setdefault(area, json.loads(payload))
        regional = [(area, data) for area, data in context.items() if area in areas and (not district or data.get("district_name") == district)]
        valid = [(area, data) for area, data in regional if data.get(criterion) is not None]
        valid.sort(key=lambda pair: (-pair[1][criterion], areas[pair[0]][0], pair[0]))
        # Same-period Seoul percentiles; missing values are not scored as zero.
        weights = {"resident_population": .30, "working_population": .20, "foot_traffic": .30, "facility_count": .20}
        pools = {key: sorted(float(d[key]) for a, d in context.items() if a in areas and d.get(key) is not None) for key in weights}
        from bisect import bisect_left, bisect_right
        def score(data):
            parts = []
            for key, weight in weights.items():
                values = pools[key]
                value = data.get(key)
                pct = None if value is None or not values else 100 * (bisect_left(values, float(value)) + bisect_right(values, float(value))) / (2 * len(values))
                parts.append({"label": labels[key], "weight": weight, "percentile": pct})
            total = round(sum(p["percentile"] * p["weight"] for p in parts), 1) if all(p["percentile"] is not None for p in parts) else None
            reasons = sorted((p for p in parts if p["percentile"] is not None), key=lambda p: -p["percentile"] * p["weight"])[:2]
            return {"value": total, "parts": parts, "reasons": [f'{p["label"]} 규모 백분위 {p["percentile"]:.0f}점' for p in reasons]}
        candidates = []
        for rank, (area, data) in enumerate(valid[:count], 1):
            candidates.append({"commercial_area_id": area, "commercial_area_name": areas[area][0], "district_name": data.get("district_name"), "rank": rank, "selected": True, "industry": {"code": industry_code, "name": names[industry_code]}, "as_of_period": period, "latest_observed_period": period, "location": {k: data.get(k) for k in ["latitude", "longitude", "district_name"]}, "industry_available": area in available, "criterion": labels[criterion], "criterion_value": data[criterion], "criterion_unit": "곳" if criterion == "facility_count" else "명", "site_metrics": [{"label": label, "value": data.get(key), "unit": "곳" if key == "facility_count" else "명"} for key, label in labels.items()], "scores": {"total": None}, "field_checks": ["실제 고객층·시간대별 동선·주변 경쟁점 영업 상태를 확인하세요."], "is_new_site": True})
        for candidate in candidates:
            candidate["location_score"] = score(context[candidate["commercial_area_id"]])
        scored = sorted((c for c in candidates if c["location_score"]["value"] is not None), key=lambda c: (-c["location_score"]["value"], c["commercial_area_name"], c["commercial_area_id"]))
        candidates.sort(key=lambda c: (c["location_score"]["value"] is None, -(c["location_score"]["value"] or 0), c["commercial_area_name"], c["commercial_area_id"]))
        for display_rank, candidate in enumerate(candidates, 1):
            candidate["criterion_rank"] = candidate["rank"]
            candidate["rank"] = display_rank
            candidate["auto_compare"] = candidate in scored[:5]
        return {"auto_compare_count": min(5, len(scored)), "mode": "new_site_exploration", "status": "draft", "candidates": candidates, "selected_count": len(candidates), "pool_count": len(areas), "regional_pool_count": len(regional), "valid_count": len(valid), "criterion": labels[criterion], "reference_period": period, "industry": {"code": industry_code, "name": names[industry_code]}, "limitations": "규모 순서이며 창업 적합·성공·수익 순위가 아닙니다. 업종 자료 없는 상권도 포함하며 자료 없음은 점포 부재를 의미하지 않습니다."}

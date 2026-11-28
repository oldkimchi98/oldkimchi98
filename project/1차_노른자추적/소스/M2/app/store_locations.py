"""Present source-dated nearby records without modifying historical scores."""

import math
import sqlite3
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query


def install_store_locations(app, root):
    path = Path(root) / "data/processed/store_locations.sqlite3"
    router = APIRouter()

    def connect():
        if not path.exists():
            raise HTTPException(
                503, "보유 점포자료" + " 색인 미준비"
            )
        c = sqlite3.connect(path)
        c.row_factory = sqlite3.Row
        return c

    @router.get("/api/v1/store-location-categories")
    async def categories():
        with connect() as c:
            rows = c.execute(
                "SELECT category,count(*) n FROM stores GROUP BY category ORDER BY category"
            ).fetchall()
        return {"period": "2026-06", "items": [dict(r) for r in rows]}

    @router.get("/api/v1/nearby-stores")
    async def nearby(
        category: str = Query(max_length=100),
        lat: float = Query(ge=33, le=39),
        lng: float = Query(ge=124, le=132),
        radius: int = Query(default=500, ge=100, le=2000),
    ):
        dy = radius / 111000
        dx = dy / math.cos(math.radians(lat))
        with connect() as c:
            rows = c.execute(
                "SELECT * FROM stores WHERE category=? AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?",
                (category, lat - dy, lat + dy, lng - dx, lng + dx),
            ).fetchall()
        items = []
        for r in rows:
            a = (
                math.sin(math.radians(r["lat"] - lat) / 2) ** 2
                + math.cos(math.radians(lat))
                * math.cos(math.radians(r["lat"]))
                * math.sin(math.radians(r["lng"] - lng) / 2) ** 2
            )
            distance = 6371000 * 2 * math.atan2(math.sqrt(a), math.sqrt(max(0, 1 - a)))
            if distance <= radius:
                items.append({**dict(r), "distance_m": round(distance)})
        items.sort(key=lambda r: (r["distance_m"], r["id"]))
        return {
            "period": "2026-06",
            "category": category,
            "radius_m": radius,
            "count": len(items),
            "items": items,
            "limitation": "상권 대표 좌표 기준 직선거리. 2026년 6월 기록이며 현재 영업·누락 여부는 미확인. 0건은 실제 점포 부재를 뜻하지 않음. 2025년 점수에 합산하지 않음.",
        }

    app.include_router(router)

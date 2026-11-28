from __future__ import annotations

import json
import sqlite3
from abc import ABC, abstractmethod
from functools import lru_cache
from pathlib import Path
from typing import Any, ClassVar


class CommercialAreaDataAdapter(ABC):
    is_demo_data: bool
    data_version: str

    @property
    @abstractmethod
    def ready(self) -> bool: ...

    @abstractmethod
    def periods(self) -> list[str]: ...

    @abstractmethod
    def industries(self, year_quarter: str | None = None) -> list[dict[str, str]]: ...

    @abstractmethod
    def search_areas(
        self, industry_code: str, year_quarter: str, query: str = "", limit: int = 30
    ) -> list[dict[str, Any]]: ...

    @abstractmethod
    def load_candidate_history(
        self, commercial_area_id: str, industry_code: str, year_quarter: str
    ) -> list[dict[str, Any]]: ...

    def load_reference_histories(
        self, industry_code: str, year_quarter: str
    ) -> dict[str, list[dict[str, Any]]]:
        return {
            str(row["commercial_area_id"]): self.load_candidate_history(
                str(row["commercial_area_id"]), industry_code, year_quarter
            )
            for row in self.search_areas(industry_code, year_quarter, limit=100000)
        }


class SqliteCommercialAreaAdapter(CommercialAreaDataAdapter):
    is_demo_data = False

    def __init__(self, path: Path):
        self.path = path
        self.data_version = "unavailable"
        self.load_reference_histories = lru_cache(maxsize=8)(self.load_reference_histories)
        if self.ready:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT value FROM metadata WHERE key = 'data_version'"
                ).fetchone()
                self.data_version = row[0] if row else "unknown"
            context = self.path.with_name("comparison_context.sqlite3")
            if context.is_file():
                with sqlite3.connect(context) as con:
                    manifest = json.loads(
                        con.execute("SELECT value FROM metadata WHERE key='manifest'").fetchone()[0]
                    )
                    self.data_version += "+context-" + manifest["version"]

    @property
    def ready(self) -> bool:
        if not self.path.is_file():
            return False
        try:
            with self._connect() as connection:
                row = connection.execute("SELECT COUNT(*) FROM commercial_area_metrics").fetchone()
                return bool(row and row[0] > 0)
        except sqlite3.Error:
            return False

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA query_only = ON")
        return connection

    def periods(self) -> list[str]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT DISTINCT year_quarter FROM commercial_area_metrics ORDER BY year_quarter"
            ).fetchall()
        return [row[0] for row in rows]

    def industries(self, year_quarter: str | None = None) -> list[dict[str, str]]:
        sql = (
            "SELECT DISTINCT industry_code, industry_name FROM commercial_area_metrics "
            + ("WHERE year_quarter = ? " if year_quarter else "")
            + "ORDER BY industry_name, industry_code"
        )
        parameters: tuple[Any, ...] = (year_quarter,) if year_quarter else ()
        with self._connect() as connection:
            rows = connection.execute(sql, parameters).fetchall()
        return [{"code": row[0], "name": row[1]} for row in rows]

    def search_areas(
        self, industry_code: str, year_quarter: str, query: str = "", limit: int = 30
    ) -> list[dict[str, Any]]:
        query = query.strip()
        like = f"%{query}%"
        with self._connect() as connection:
            rows = connection.execute(
                """
                SELECT commercial_area_id, commercial_area_name, area_type_name,
                       store_count, estimated_sales
                FROM commercial_area_metrics
                WHERE industry_code = ? AND year_quarter = ?
                  AND (? = '' OR commercial_area_name LIKE ? OR commercial_area_id LIKE ?)
                ORDER BY commercial_area_name, commercial_area_id
                LIMIT ?
                """,
                (industry_code, year_quarter, query, like, like, min(max(limit, 1), 100)),
            ).fetchall()
        return [dict(row) for row in rows]

    def load_reference_histories(
        self, industry_code: str, year_quarter: str
    ) -> dict[str, list[dict[str, Any]]]:
        year, quarter = int(year_quarter[:4]), int(year_quarter[-1])
        lower = year * 4 + quarter - 4
        with self._connect() as con:
            rows = [
                dict(r)
                for r in con.execute(
                    "SELECT * FROM commercial_area_metrics WHERE industry_code=? AND year_quarter<=? ORDER BY year_quarter",
                    (industry_code, year_quarter),
                )
            ]
        current_ids = {r["commercial_area_id"] for r in rows if r["year_quarter"] == year_quarter}
        combined = {}
        context = self.path.with_name("comparison_context.sqlite3")
        if context.is_file():
            with sqlite3.connect(context) as con:
                for period, area, payload in con.execute(
                    "SELECT period,area,payload FROM context WHERE industry=? AND period<=?",
                    (industry_code, year_quarter),
                ):
                    if area in current_ids and int(period[:4]) * 4 + int(period[-1]) >= lower:
                        r = json.loads(payload)
                        r.update(
                            commercial_area_id=area, industry_code=industry_code, is_demo_data=False
                        )
                        combined[(area, period)] = r
        for r in rows:
            period = r["year_quarter"]
            if (
                r["commercial_area_id"] in current_ids
                and int(period[:4]) * 4 + int(period[-1]) >= lower
            ):
                key = (r["commercial_area_id"], period)
                extra = combined.get(key, {})
                extra.update(r)
                combined[key] = extra
        result = {area: [] for area in sorted(current_ids)}
        for (area, period), r in sorted(combined.items()):
            result[area].append(r)
        return result

    def load_area_identity(self, area: str, period: str) -> dict[str, Any]:
        """Area identity is independent of availability of industry metrics."""
        with self._connect() as con:
            row = con.execute(
                "SELECT commercial_area_name,area_type_name FROM commercial_area_metrics "
                "WHERE commercial_area_id=? AND year_quarter=? LIMIT 1", (area, period)
            ).fetchone()
        if row is None:
            return {}
        identity = dict(row)
        context = self.path.with_name("comparison_context.sqlite3")
        if context.is_file():
            with sqlite3.connect(context) as con:
                record = con.execute("SELECT payload FROM context WHERE area=? AND period=? LIMIT 1", (area, period)).fetchone()
            if record:
                data = json.loads(record[0])
                identity["location"] = {key: data.get(key) for key in ["district_name", "latitude", "longitude", "change_label"]}
                import statistics
                fields = {"resident_population": "상주인구", "working_population": "직장인구", "foot_traffic": "유동인구", "facility_count": "집객시설", "subway_count": "지하철역", "bus_stop_count": "버스정류장"}
                with sqlite3.connect(context) as con:
                    records = con.execute("SELECT area,payload FROM context WHERE period=?", (period,)).fetchall()
                universe = {}
                for area_id, payload in records:
                    universe.setdefault(area_id, json.loads(payload))
                metrics = []
                for key, label in fields.items():
                    values = [r[key] for r in universe.values() if r.get(key) is not None]
                    value = data.get(key)
                    metrics.append({"key": key, "label": label, "value": value, "unit": "명" if key.endswith("population") or key == "foot_traffic" else "곳", "median": statistics.median(values) if values else None, "sample_size": len(values), "percentile": round(100*(sum(v < value for v in values)+0.5*sum(v == value for v in values))/len(values),1) if value is not None and values else None})
                identity["site_review"] = {"period": period, "metrics": metrics, "scope": "같은 분기의 보유 서울 상권 (상권별 중복 제거)", "source": "보유 서울시 상권분석 인구·집객시설 자료", "note": "인구·시설의 상대적 규모이며 해당 업종 이용 수요나 성공확률이 아닙니다. 유동인구는 자료의 집계값으로 고유 방문자 수가 아닙니다."}

        return identity

    def load_candidate_history(
        self, commercial_area_id: str, industry_code: str, year_quarter: str
    ) -> list[dict[str, Any]]:
        return [
            dict(row)
            for row in self.load_reference_histories(industry_code, year_quarter).get(
                commercial_area_id, []
            )
        ]


class DemoCommercialAreaAdapter(CommercialAreaDataAdapter):
    """실데이터가 준비되지 않았을 때만 사용하는 명시적 합성 데이터 어댑터."""

    is_demo_data = True
    data_version = "synthetic-seed-20250924-v1"
    _names: ClassVar[tuple[str, ...]] = (
        "가상 햇살길",
        "가상 나무길",
        "가상 강변길",
        "가상 별빛길",
        "가상 바람길",
    )

    def __init__(self) -> None:
        self._rows = self._build_rows()

    @property
    def ready(self) -> bool:
        return True

    def _build_rows(self) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        periods = ["2025-Q1", "2025-Q2", "2025-Q3", "2025-Q4"]
        for area_index, name in enumerate(self._names, start=1):
            for quarter_index, period in enumerate(periods, start=1):
                base = 180_000_000 + area_index * 35_000_000
                rows.append(
                    {
                        "year_quarter": period,
                        "area_type_code": "D",
                        "area_type_name": "합성 상권",
                        "commercial_area_id": f"900000{area_index}",
                        "commercial_area_name": name,
                        "industry_code": "DEMO001",
                        "industry_name": "데모 카페",
                        "estimated_sales": base + quarter_index * 8_000_000,
                        "estimated_sales_transactions": 1000 + area_index * 80 + quarter_index * 20,
                        "store_count": 7 + area_index * 2 + quarter_index % 2,
                        "similar_store_count": 8 + area_index * 2,
                        "opening_count": (area_index + quarter_index) % 3,
                        "closing_count": (area_index * quarter_index) % 3,
                        "franchise_count": area_index % 3,
                        "hinterland_sales": base * 2 + quarter_index * 10_000_000,
                        "is_demo_data": 1,
                        "data_version": self.data_version,
                    }
                )
        return rows

    def periods(self) -> list[str]:
        return sorted({row["year_quarter"] for row in self._rows})

    def industries(self, year_quarter: str | None = None) -> list[dict[str, str]]:
        return [{"code": "DEMO001", "name": "데모 카페"}]

    def search_areas(
        self, industry_code: str, year_quarter: str, query: str = "", limit: int = 30
    ) -> list[dict[str, Any]]:
        query = query.strip().lower()
        items = []
        for row in self._rows:
            if row["industry_code"] != industry_code or row["year_quarter"] != year_quarter:
                continue
            if (
                query
                and query not in row["commercial_area_name"].lower()
                and query not in row["commercial_area_id"]
            ):
                continue
            items.append(
                {
                    key: row[key]
                    for key in (
                        "commercial_area_id",
                        "commercial_area_name",
                        "area_type_name",
                        "store_count",
                        "estimated_sales",
                    )
                }
            )
        return items[:limit]

    def load_candidate_history(
        self, commercial_area_id: str, industry_code: str, year_quarter: str
    ) -> list[dict[str, Any]]:
        return [
            dict(row)
            for row in self._rows
            if row["commercial_area_id"] == commercial_area_id
            and row["industry_code"] == industry_code
            and row["year_quarter"] <= year_quarter
        ][-4:]


class UnavailableCommercialAreaAdapter(CommercialAreaDataAdapter):
    is_demo_data = False
    data_version = "unavailable"
    ready = False

    def periods(self) -> list[str]:
        return []

    def industries(self, year_quarter: str | None = None) -> list[dict[str, str]]:
        return []

    def search_areas(
        self, industry_code: str, year_quarter: str, query: str = "", limit: int = 30
    ) -> list[dict[str, Any]]:
        return []

    def load_candidate_history(
        self, commercial_area_id: str, industry_code: str, year_quarter: str
    ) -> list[dict[str, Any]]:
        return []


def create_data_adapter(mode: str, path: Path) -> CommercialAreaDataAdapter:
    if mode == "demo":
        return DemoCommercialAreaAdapter()
    real = SqliteCommercialAreaAdapter(path)
    if real.ready:
        return real
    if mode == "auto":
        return DemoCommercialAreaAdapter()
    return UnavailableCommercialAreaAdapter()

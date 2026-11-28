from __future__ import annotations

import json
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any


class ComparisonNotFoundError(LookupError):
    pass


class InvalidStatusTransitionError(ValueError):
    pass


def _now() -> str:
    return datetime.now(UTC).isoformat()


class ComparisonRepository:
    def __init__(self, path: Path):
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        return connection

    def _initialize(self) -> None:
        with self._connect() as connection:
            connection.execute("PRAGMA journal_mode = WAL")
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS comparisons (
                    comparison_id TEXT PRIMARY KEY,
                    status TEXT NOT NULL CHECK(status IN ('draft', 'reviewed', 'approved')),
                    request_json TEXT NOT NULL,
                    result_json TEXT NOT NULL,
                    report_markdown TEXT NOT NULL,
                    calculation_version TEXT NOT NULL,
                    data_version TEXT NOT NULL,
                    prompt_version TEXT,
                    workflow_trace_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    reviewed_at TEXT,
                    reviewed_by TEXT,
                    approved_at TEXT,
                    approved_by TEXT
                )
                """
            )

    def save(
        self,
        *,
        comparison_id: str,
        request: dict[str, Any],
        result: dict[str, Any],
        report_markdown: str,
    ) -> None:
        created_at = result.get("created_at") or _now()
        result["created_at"] = created_at
        result["status"] = "draft"
        with self._connect() as connection:
            connection.execute(
                """
                INSERT INTO comparisons (
                    comparison_id, status, request_json, result_json, report_markdown,
                    calculation_version, data_version, prompt_version, workflow_trace_json,
                    created_at
                ) VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    comparison_id,
                    json.dumps(request, ensure_ascii=False),
                    json.dumps(result, ensure_ascii=False),
                    report_markdown,
                    result["calculation_version"],
                    result["data_version"],
                    result.get("prompt_version"),
                    json.dumps(result.get("workflow", {}), ensure_ascii=False),
                    created_at,
                ),
            )

    def get(self, comparison_id: str) -> dict[str, Any]:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT * FROM comparisons WHERE comparison_id = ?", (comparison_id,)
            ).fetchone()
        if row is None:
            raise ComparisonNotFoundError(comparison_id)
        result = json.loads(row["result_json"])
        result.update(
            {
                "status": row["status"],
                "created_at": row["created_at"],
                "reviewed_at": row["reviewed_at"],
                "reviewed_by": row["reviewed_by"],
                "approved_at": row["approved_at"],
                "approved_by": row["approved_by"],
            }
        )
        return result

    def get_report(self, comparison_id: str) -> str:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT report_markdown FROM comparisons WHERE comparison_id = ?",
                (comparison_id,),
            ).fetchone()
        if row is None:
            raise ComparisonNotFoundError(comparison_id)
        return row[0]

    def transition(self, comparison_id: str, target: str, actor: str) -> dict[str, Any]:
        expected = {"reviewed": "draft", "approved": "reviewed"}
        if target not in expected:
            raise InvalidStatusTransitionError("지원하지 않는 상태입니다.")
        timestamp = _now()
        time_column = "reviewed_at" if target == "reviewed" else "approved_at"
        actor_column = "reviewed_by" if target == "reviewed" else "approved_by"
        with self._connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute(
                "SELECT status, result_json FROM comparisons WHERE comparison_id = ?",
                (comparison_id,),
            ).fetchone()
            if row is None:
                raise ComparisonNotFoundError(comparison_id)
            if row["status"] != expected[target]:
                raise InvalidStatusTransitionError(
                    f"{row['status']} 상태에서는 {target} 상태로 변경할 수 없습니다."
                )
            result = json.loads(row["result_json"])
            result["status"] = target
            result[time_column] = timestamp
            result[actor_column] = actor
            connection.execute(
                f"""
                UPDATE comparisons
                SET status = ?, {time_column} = ?, {actor_column} = ?, result_json = ?
                WHERE comparison_id = ?
                """,
                (
                    target,
                    timestamp,
                    actor,
                    json.dumps(result, ensure_ascii=False),
                    comparison_id,
                ),
            )
        return self.get(comparison_id)


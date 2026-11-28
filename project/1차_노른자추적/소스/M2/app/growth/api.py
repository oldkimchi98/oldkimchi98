from __future__ import annotations

import json
import os
import secrets
import sqlite3
import time
import uuid
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, PlainTextResponse
from pydantic import BaseModel, Field

from app.data import SqliteCommercialAreaAdapter
from app.growth.data import GrowthRequest, Panel, load_panel, synthetic_panel
from app.growth.model import load_model
from app.growth.observed import ObservedCatalog, run_observed
from app.growth.workflow import DISCLAIMER, run_growth_workflow
from app.storage import ComparisonNotFoundError, InvalidStatusTransitionError


class GrowthService:
    def __init__(
        self,
        root: Path,
        repository,
        checkpoints: Path,
        provider: str,
        model: str,
        data_mode: str = "auto",
    ):
        self.repository, self.checkpoints = repository, checkpoints
        self.provider, self.model = provider, model
        self.sessions = {}
        self.error = None
        mode = os.getenv(
            "GROWTH_DATA_MODE",
            "observed"
            if (root / "data/processed/comparison_context.sqlite3").exists() and data_mode != "demo"
            else "demo",
        )
        try:
            if mode == "observed":
                self.observed_adapter = SqliteCommercialAreaAdapter(
                    root / "data/processed/commercial_area.sqlite3"
                )
                self.panel = ObservedCatalog(self.observed_adapter)
                self.artifact = {"mode": "real_observed_screening"}
            elif mode == "demo":
                self.panel = synthetic_panel()
                model_path = root / "data/growth/demo-model.json"
            elif mode == "real":
                panel_path = os.getenv("GROWTH_PANEL_PATH")
                if not panel_path:
                    raise ValueError("GROWTH_PANEL_PATH 미설정")
                self.panel = load_panel(Path(panel_path))
                if self.panel.is_demo_data:
                    raise ValueError("real 모드에 합성 데이터 금지")
                model_path = Path(
                    os.getenv("GROWTH_MODEL_PATH", str(root / "data/growth/real-model.json"))
                )
            else:
                raise ValueError("GROWTH_DATA_MODE은 demo, observed 또는 real")
            if mode != "observed":
                self.artifact = load_model(model_path, self.panel)
        except (ValueError, OSError, KeyError) as exc:
            self.error = type(exc).__name__
            self.panel = getattr(self, "panel", Panel([]))
            self.artifact = None
        self.path = repository.path
        with sqlite3.connect(self.path) as connection:
            connection.execute(
                "CREATE TABLE IF NOT EXISTS growth_jobs (run_id TEXT PRIMARY KEY, request_json TEXT NOT NULL, status TEXT NOT NULL, error_type TEXT)"
            )
            connection.execute(
                "CREATE TABLE IF NOT EXISTS growth_outcomes (run_id TEXT PRIMARY KEY, result_json TEXT NOT NULL)"
            )
            # In-flight work cannot silently remain running after a process restart.
            connection.execute(
                "UPDATE growth_jobs SET status='failed', error_type='ProcessInterrupted' WHERE status IN ('queued','running')"
            )

    def job(self, run_id):
        with sqlite3.connect(self.path) as connection:
            row = connection.execute(
                "SELECT status,error_type FROM growth_jobs WHERE run_id=?", (run_id,)
            ).fetchone()
        if row is None:
            raise HTTPException(404, "성장 발굴 작업을 찾을 수 없습니다.")
        if row[0] == "completed":
            return self.repository.get(run_id)
        return {"run_id": run_id, "execution_status": row[0], "error_type": row[1]}

    def require_model(self):
        if not self.panel.rows or self.artifact is None:
            raise HTTPException(
                503, "성장 데이터 또는 모델 미준비. 명시적 학습 명령과 데이터 계약을 확인하세요."
            )

    def update(self, run_id, status, error=None):
        with sqlite3.connect(self.path) as connection:
            connection.execute(
                "UPDATE growth_jobs SET status=?,error_type=? WHERE run_id=?",
                (status, error, run_id),
            )

    async def execute(self, run_id, body):
        self.update(run_id, "running")
        started = time.perf_counter()
        try:
            if hasattr(self, "observed_adapter"):
                output = await run_observed(self.observed_adapter, body, run_id)
            else:
                output = await run_growth_workflow(
                    self.panel,
                    self.artifact,
                    body,
                    run_id,
                    self.checkpoints,
                    self.provider,
                    self.model,
                )
            output["result"]["service_metrics"]["total_response_seconds"] = (
                time.perf_counter() - started
            )
            self.repository.save(
                comparison_id=run_id,
                request=body,
                result=output["result"],
                report_markdown=output["report_markdown"],
            )
            self.update(run_id, "completed")
        except Exception as exc:  # noqa: BLE001 - isolate provider/candidate/job failures
            # Persist type only: no tokens, external provider messages, arbitrary user text in logs.
            self.update(run_id, "failed", type(exc).__name__)

    def completed(self, run_id):
        result = self.job(run_id)
        if result.get("execution_status") not in {"completed", "partial"}:
            raise HTTPException(409, "완료된 작업만 검토할 수 있습니다.")
        return result


class ReviewBody(BaseModel):
    actor: str = Field("local-reviewer", min_length=1, max_length=80)


def install_growth(app, settings, repository):
    service = GrowthService(
        settings.project_root,
        repository,
        settings.checkpoint_dir,
        settings.agent_provider,
        settings.openai_model,
        settings.data_mode,
    )
    app.state.growth = service
    router = APIRouter()

    @router.get("/growth", response_class=HTMLResponse)
    async def page():
        source = (Path(__file__).parents[1] / "templates/unified.html").read_text(
            encoding="utf-8-sig"
        )
        guide = (Path(__file__).parents[1] / "templates/score-guide.html").read_text(
            encoding="utf-8-sig"
        )
        return source.replace("{{ initial_mode }}", "growth").replace(
            '{% include "score-guide.html" %}', guide
        )

    @router.get("/api/v1/growth-catalog")
    async def catalog():
        return {
            **service.panel.catalog(),
            "is_demo_data": service.panel.is_demo_data,
            "disclaimer": DISCLAIMER,
        }

    @router.get("/api/v1/regions")
    async def regions():
        return {
            "items": service.panel.catalog()["regions"],
            "is_demo_data": service.panel.is_demo_data,
        }

    @router.get("/api/v1/model-info")
    async def model_info():
        artifact = service.artifact
        if hasattr(service, "observed_adapter"):
            return {
                "mode": "real_observed_screening",
                "ready": True,
                "forecast_ready": False,
                "selected_method": "관측 지표 비교",
                "data_version": service.panel.data_version,
                "quality_claim": "실제 상권 후보 선별; 다음 분기 예측 미검증·미제공",
            }
        if artifact is None:
            return {
                "mode": "unavailable",
                "ready": False,
                "data_version": service.panel.data_version,
                "error_type": service.error,
            }
        return {
            k: artifact[k]
            for k in (
                "mode",
                "model_version",
                "data_version",
                "feature_version",
                "target",
                "supported_horizons",
                "available_at",
                "selected_method",
                "threshold_business_growth",
                "quality_claim",
                "split_counts",
            )
        } | {
            "ready": True,
            "evaluation": artifact["test"][artifact["selected_method"]],
            "probability": None,
            "interval": None,
            "llm": "configured"
            if service.provider == "openai" and os.getenv("OPENAI_API_KEY")
            else "not_configured_template_fallback",
        }

    @router.post("/api/v1/growth-candidates", status_code=202)
    async def create(body: GrowthRequest, background: BackgroundTasks):
        service.require_model()
        catalog = service.panel.catalog()
        if body.industry_code not in {i["code"] for i in catalog["industries"]}:
            raise HTTPException(400, "지원하지 않는 업종")
        if body.as_of_period not in catalog["periods"]:
            raise HTTPException(400, "지원하지 않는 기준 분기")
        if set(body.regions + body.excluded_regions) - {r["code"] for r in catalog["regions"]}:
            raise HTTPException(400, "지원하지 않는 지역")
        if hasattr(service, "observed_adapter") and (
            body.as_of_date is not None
            or any(
                getattr(body, k) is not None
                for k in ("total_budget", "max_deposit", "max_monthly_rent")
            )
        ):
            raise HTTPException(
                400, "관측 후보 선별에서는 비용과 과거 공개시점 조건을 지원하지 않습니다."
            )
        run_id = str(uuid.uuid4())
        data = body.model_dump(mode="json")
        with sqlite3.connect(service.path) as connection:
            connection.execute(
                "INSERT INTO growth_jobs VALUES (?,?,'queued',NULL)",
                (run_id, json.dumps(data, ensure_ascii=False)),
            )
        background.add_task(service.execute, run_id, data)
        return {"run_id": run_id, "execution_status": "queued"}

    @router.get("/api/v1/growth-candidates/{run_id}")
    async def get(run_id: str):
        return service.job(run_id)

    @router.get("/api/v1/growth-candidates/{run_id}/candidates/{area_id}")
    async def candidate(run_id: str, area_id: str):
        result = service.completed(run_id)
        item = next((c for c in result["candidates"] if c["commercial_area_id"] == area_id), None)
        if item is None:
            raise HTTPException(404, "후보를 찾을 수 없습니다.")
        return item

    @router.get("/api/v1/growth-candidates/{run_id}/report", response_class=PlainTextResponse)
    async def report(run_id: str):
        service.completed(run_id)
        return repository.get_report(run_id)

    @router.post("/api/v1/growth-session")
    async def session(request: Request, response: Response):
        # A local desktop reviewer session, not an Internet multiuser identity system.
        if request.client.host not in {"127.0.0.1", "::1", "testclient"}:
            raise HTTPException(403, "검토 세션은 로컬 접속만 허용")
        if request.headers.get("origin") and request.headers["origin"] != str(
            request.base_url
        ).rstrip("/"):
            raise HTTPException(403, "동일 출처만 허용")
        token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        service.sessions[token] = {
            "csrf": csrf,
            "actor": "local-reviewer",
            "expires": time.monotonic() + 3600,
        }
        response.set_cookie("growth_session", token, httponly=True, samesite="strict", max_age=3600)
        return {"csrf_token": csrf, "actor": "local-reviewer"}

    def reviewer(request):
        record = service.sessions.get(request.cookies.get("growth_session", ""))
        if (
            not record
            or record["expires"] < time.monotonic()
            or not secrets.compare_digest(record["csrf"], request.headers.get("x-review-token", ""))
        ):
            raise HTTPException(401, "검토 세션 또는 요청 토큰이 필요합니다.")
        return record["actor"]

    async def transition(run_id, target, request):
        actor = reviewer(request)
        service.completed(run_id)
        try:
            return repository.transition(run_id, target, actor)
        except (ComparisonNotFoundError, InvalidStatusTransitionError) as exc:
            raise HTTPException(409, "잘못된 검토 상태 전환") from exc

    @router.post("/api/v1/growth-candidates/{run_id}/review")
    async def review(run_id: str, request: Request, body: ReviewBody):
        return await transition(run_id, "reviewed", request)

    @router.post("/api/v1/growth-candidates/{run_id}/approve")
    async def approve(run_id: str, request: Request, body: ReviewBody):
        return await transition(run_id, "approved", request)

    @router.post("/api/v1/growth-candidates/{run_id}/outcomes")
    async def outcomes(run_id: str, request: Request):
        import math

        reviewer(request)
        result = service.completed(run_id)
        if result["is_demo_data"] != service.panel.is_demo_data:
            raise HTTPException(409, "실제·합성 결과 혼합 금지")
        if result.get("mode") == "real_observed_screening":
            return {
                "run_id": run_id,
                "status": "forecast_not_provided",
                "items": [],
                "automatic_retraining": False,
            }
        items = []
        for c in result["candidates"]:
            rows = [
                r
                for r in service.panel.rows
                if r.commercial_area_id == c["commercial_area_id"]
                and r.industry_code == c["industry"]["code"]
                and r.year_quarter == c["target_period"]
                and r.estimated_sales is not None
            ]
            base_rows = [
                r
                for r in service.panel.rows
                if r.commercial_area_id == c["commercial_area_id"]
                and r.industry_code == c["industry"]["code"]
                and r.year_quarter == c["as_of_period"]
                and r.estimated_sales is not None
            ]
            base = (
                min(base_rows, key=lambda r: r.published_at).estimated_sales if base_rows else None
            )
            if rows and base is not None and c["forecast"]["value"] is not None:
                actual = min(rows, key=lambda r: r.published_at)
                if actual.published_at.isoformat() <= c["as_of_date"]:
                    raise HTTPException(409, "과거 정답이 예측 전에 공개된 잘못된 추적")
                growth = math.log1p(actual.estimated_sales) - math.log1p(base)
                items.append(
                    {
                        "commercial_area_id": c["commercial_area_id"],
                        "actual_log_growth": growth,
                        "predicted_log_growth": c["forecast"]["value"],
                        "absolute_error": abs(growth - c["forecast"]["value"]),
                        "published_at": actual.published_at.isoformat(),
                        "source": actual.source_name,
                    }
                )
        tracking = {
            "run_id": run_id,
            "status": "available" if items else "awaiting_target_data",
            "items": items,
            "automatic_retraining": False,
        }
        with sqlite3.connect(service.path) as connection:
            connection.execute(
                "INSERT OR REPLACE INTO growth_outcomes VALUES (?,?)",
                (run_id, json.dumps(tracking)),
            )
        return tracking

    app.include_router(router)

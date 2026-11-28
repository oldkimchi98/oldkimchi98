from __future__ import annotations

import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from app.config import PROJECT_ROOT, Settings
from app.data import CommercialAreaDataAdapter, create_data_adapter
from app.models import ActorRequest, ComparisonRequest
from app.storage import (
    ComparisonNotFoundError,
    ComparisonRepository,
    InvalidStatusTransitionError,
)
from app.workflow import run_comparison_workflow

load_dotenv(PROJECT_ROOT / ".env")


def create_app(
    *,
    settings: Settings | None = None,
    adapter: CommercialAreaDataAdapter | None = None,
    repository: ComparisonRepository | None = None,
) -> FastAPI:
    settings = (settings or Settings()).validate()
    data_adapter = adapter or create_data_adapter(settings.data_mode, settings.data_db_path)
    comparison_repository = repository or ComparisonRepository(settings.app_db_path)
    settings.checkpoint_dir.mkdir(parents=True, exist_ok=True)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.settings = settings
        app.state.adapter = data_adapter
        app.state.repository = comparison_repository
        yield

    app = FastAPI(
        title="예비 창업자용 후보 상권 비교 도우미",
        version="0.1.0",
        lifespan=lifespan,
    )
    from starlette.middleware.trustedhost import TrustedHostMiddleware

    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "[::1]", "testserver"]
    )
    app.state.settings = settings
    app.state.adapter = data_adapter
    app.state.repository = comparison_repository
    from app.new_sites import install_new_sites
    install_new_sites(app, data_adapter)
    static_path = Path(__file__).parent / "static"
    app.mount("/static", StaticFiles(directory=static_path), name="static")
    templates = Jinja2Templates(directory=Path(__file__).parent / "templates")

    @app.get("/", response_class=HTMLResponse)
    async def index(request: Request):
        return templates.TemplateResponse(request, "strategy.html", {})

    @app.get("/commercial", response_class=HTMLResponse)
    async def commercial(request: Request):
        return templates.TemplateResponse(request, "guided.html", {})

    @app.get("/commercial/single", response_class=HTMLResponse)
    async def commercial_single(request: Request):
        return templates.TemplateResponse(request, "single.html", {})

    @app.get("/commercial/classic", response_class=HTMLResponse)
    async def commercial_classic(request: Request):
        return templates.TemplateResponse(request, "unified.html", {"initial_mode": "comparison"})

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready")
    async def ready() -> dict[str, Any]:
        return {
            "ready": bool(data_adapter.ready) and app.state.growth.artifact is not None,
            "data_mode": "demo" if data_adapter.is_demo_data else "real",
            "data_version": data_adapter.data_version,
            "agent_framework": "configured",
            "growth_data_ready": bool(app.state.growth.panel.rows),
            "growth_model_ready": app.state.growth.artifact is not None,
            "growth_mode": app.state.growth.artifact["mode"]
            if app.state.growth.artifact
            else "unavailable",
            "llm": "configured"
            if settings.agent_provider == "openai"
            and bool(__import__("os").getenv("OPENAI_API_KEY"))
            else "not_configured_template_fallback",
        }

    def require_ready() -> None:
        if not data_adapter.ready:
            raise HTTPException(
                status_code=503,
                detail="데이터 어댑터가 준비되지 않았습니다. scripts/prepare_data.py를 실행하세요.",
            )

    @app.get("/api/v1/industries")
    async def industries(
        year_quarter: str | None = None, purpose: str = "comparison"
    ) -> dict[str, Any]:
        if purpose == "growth":
            catalog = app.state.growth.panel.catalog()
            return {
                "items": catalog["industries"],
                "periods": catalog["periods"],
                "is_demo_data": app.state.growth.panel.is_demo_data,
            }
        require_ready()
        return {
            "items": data_adapter.industries(year_quarter),
            "periods": data_adapter.periods(),
            "is_demo_data": data_adapter.is_demo_data,
        }

    @app.get("/api/v1/commercial-areas")
    async def commercial_areas(
        industry_code: str,
        year_quarter: str,
        q: str = Query(default="", max_length=100),
        limit: int = Query(default=30, ge=1, le=100),
    ) -> dict[str, Any]:
        require_ready()
        return {
            "items": data_adapter.search_areas(industry_code, year_quarter, q, limit),
            "is_demo_data": data_adapter.is_demo_data,
        }

    @app.get("/api/v1/commercial-area-browser")
    async def area_browser(
        industry_code: str,
        year_quarter: str,
        district: str = "",
        explore: bool = False,
        q: str = Query(default="", max_length=100),
    ):
        require_ready()
        histories = data_adapter.load_reference_histories(industry_code, year_quarter)
        items = []
        for area, history in histories.items():
            if not history:
                continue
            row = history[-1]
            if row["year_quarter"] != year_quarter:
                continue
            item = {
                k: row.get(k)
                for k in [
                    "commercial_area_name",
                    "area_type_name",
                    "store_count",
                    "district_name",
                    "latitude",
                    "longitude",
                ]
            }
            item["commercial_area_id"] = area
            items.append(item)
        if explore and hasattr(data_adapter, "path"):
            import json
            import sqlite3

            existing = {i["commercial_area_id"] for i in items}
            with sqlite3.connect(data_adapter.path) as con:
                rows = con.execute(
                    "SELECT commercial_area_id,commercial_area_name,area_type_name FROM commercial_area_metrics WHERE year_quarter=? GROUP BY commercial_area_id",
                    (year_quarter,),
                ).fetchall()
            context = {}
            context_path = data_adapter.path.with_name("comparison_context.sqlite3")
            if context_path.exists():
                with sqlite3.connect(context_path) as con:
                    for area, payload in con.execute(
                        "SELECT area,payload FROM context WHERE period=?", (year_quarter,)
                    ):
                        if area not in context:
                            context[area] = json.loads(payload)
            for area, name, kind in rows:
                if area not in existing:
                    loc = context.get(area, {})
                    items.append(
                        {
                            "commercial_area_id": area,
                            "commercial_area_name": name,
                            "area_type_name": kind,
                            "store_count": None,
                            "industry_available": False,
                            **{k: loc.get(k) for k in ["district_name", "latitude", "longitude"]},
                        }
                    )
        for item in items:
            item.setdefault("industry_available", True)
        districts = sorted({i["district_name"] for i in items if i["district_name"]})
        filtered = [
            i
            for i in items
            if (not district or i["district_name"] == district)
            and (
                not q
                or q.casefold()
                in (
                    " ".join(
                        str(i.get(k) or "")
                        for k in ["commercial_area_name", "commercial_area_id", "district_name"]
                    )
                ).casefold()
            )
        ]
        filtered.sort(key=lambda i: (i["commercial_area_name"] or "", i["commercial_area_id"]))
        return {"items": filtered, "districts": districts, "total": len(filtered)}

    @app.post("/api/v1/comparisons/basic", status_code=201)
    @app.post("/api/v1/comparisons", status_code=201)
    async def create_comparison(request_model: ComparisonRequest, request: Request) -> dict[str, Any]:
        require_ready()
        if request_model.year_quarter not in data_adapter.periods():
            raise HTTPException(status_code=400, detail="존재하지 않는 기준 분기입니다.")
        valid_industries = {
            item["code"] for item in data_adapter.industries(request_model.year_quarter)
        }
        if request_model.industry_code not in valid_industries:
            raise HTTPException(status_code=400, detail="존재하지 않는 업종입니다.")
        comparison_id = str(uuid.uuid4())
        request_data = request_model.model_dump()
        try:
            product = await run_comparison_workflow(
                request=request_data,
                comparison_id=comparison_id,
                adapter=data_adapter,
                checkpoint_root=settings.checkpoint_dir,
                agent_provider="none" if request.url.path.endswith("/basic") else settings.agent_provider,
                openai_model=settings.openai_model,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        comparison_repository.save(
            comparison_id=comparison_id,
            request=request_data,
            result=product["result"],
            report_markdown=product["report_markdown"],
        )
        return comparison_repository.get(comparison_id)

    def get_comparison_or_404(comparison_id: str) -> dict[str, Any]:
        try:
            item = comparison_repository.get(comparison_id)
            if item.get("kind") == "growth":
                raise ComparisonNotFoundError(comparison_id)
            return item
        except ComparisonNotFoundError as exc:
            raise HTTPException(status_code=404, detail="비교 요청을 찾을 수 없습니다.") from exc

    @app.get("/api/v1/comparisons/{comparison_id}")
    async def get_comparison(comparison_id: str) -> dict[str, Any]:
        return get_comparison_or_404(comparison_id)

    def transition_or_error(comparison_id: str, target: str, actor: str) -> dict[str, Any]:
        get_comparison_or_404(comparison_id)
        try:
            return comparison_repository.transition(comparison_id, target, actor)
        except ComparisonNotFoundError as exc:
            raise HTTPException(status_code=404, detail="비교 요청을 찾을 수 없습니다.") from exc
        except InvalidStatusTransitionError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post("/api/v1/comparisons/{comparison_id}/review")
    async def review_comparison(comparison_id: str, body: ActorRequest) -> dict[str, Any]:
        return transition_or_error(comparison_id, "reviewed", body.actor)

    @app.post("/api/v1/comparisons/{comparison_id}/approve")
    async def approve_comparison(comparison_id: str, body: ActorRequest) -> dict[str, Any]:
        return transition_or_error(comparison_id, "approved", body.actor)

    @app.get("/api/v1/comparisons/{comparison_id}/report", response_class=PlainTextResponse)
    async def comparison_report(comparison_id: str) -> str:
        get_comparison_or_404(comparison_id)
        try:
            return comparison_repository.get_report(comparison_id)
        except ComparisonNotFoundError as exc:
            raise HTTPException(status_code=404, detail="비교 요청을 찾을 수 없습니다.") from exc

    from app.growth.api import install_growth
    from app.personal_ai import install_personal_ai

    install_personal_ai(app)
    from app.llm_review import install_llm_review
    install_llm_review(app, get_comparison_or_404)
    from app.store_locations import install_store_locations

    install_store_locations(app, settings.project_root)
    install_growth(app, settings, comparison_repository)
    from app.strategy import install_strategy

    install_strategy(app, settings.app_db_path.parent / "strategy.sqlite3")
    return app


app = create_app()

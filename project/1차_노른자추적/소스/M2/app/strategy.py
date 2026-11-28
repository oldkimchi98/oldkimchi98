"""Business workspace, bounded jobs and evidence-backed menu development."""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal, Never

from agent_framework import Executor, WorkflowBuilder, WorkflowContext, handler
from dotenv import dotenv_values
from fastapi import HTTPException
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel, ConfigDict, Field

from app.config import PROJECT_ROOT

KEYS = ("NAVER_CLIENT_ID", "NAVER_CLIENT_SECRET", "YOUTUBE_API_KEY", "TYPESAFE_API_KEY")
ORIGINS = {}


def now():
    return datetime.now(UTC).isoformat()


def uid():
    return str(uuid.uuid4())


def load_credentials():
    # Runtime never depends on the source applications.
    paths = [PROJECT_ROOT / ".env", PROJECT_ROOT / "data/integration/credentials.env"]
    origins = {k: ORIGINS.get(k, "서버 환경변수") for k in KEYS if os.getenv(k)}
    for path in paths:
        if path.exists():
            for key, value in dotenv_values(path).items():
                if key in KEYS and value and not os.getenv(key):
                    os.environ[key] = value
                    origins[key] = str(path.relative_to(PROJECT_ROOT))
    ORIGINS.update(origins)
    return {k: {"configured": bool(os.getenv(k)), "loaded_from": origins.get(k)} for k in KEYS}


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Business(Input):
    name: str = Field(min_length=1, max_length=100)
    purpose: Literal["startup", "existing"] = "startup"
    industry: str = Field(default="", max_length=100)
    region: str = Field(default="", max_length=100)
    budget: float = Field(default=0, ge=0, le=1e12)
    brand: str = Field(default="", max_length=2000)
    customers: str = Field(default="", max_length=1000)
    target_price: float = Field(default=10000, gt=0, le=1e8)
    equipment: str = Field(default="", max_length=1000)
    cooking_minutes: int = Field(default=15, ge=1, le=1440)
    excluded: str = Field(default="", max_length=1000)
    max_cost_ratio: float = Field(default=0.35, gt=0, le=1)


class Collection(Input):
    keywords: list[str] = Field(min_length=1, max_length=3)
    discovery: bool = False
    sources: list[
        Literal["naver_datalab", "naver_shopping_insight", "youtube", "google_trends"]
    ] = Field(default_factory=lambda: ["naver_datalab", "naver_shopping_insight", "youtube"])


class Menu(Input):
    ingredient_cost: float = Field(ge=0, le=1e9)
    packaging_cost: float = Field(default=0, ge=0, le=1e9)
    waste_ratio: float = Field(default=0, ge=0, lt=1)
    sale_price: float = Field(gt=0, le=1e9)
    supplier: str = Field(default="", max_length=300)
    quote_date: str = Field(default="", max_length=30)
    lead_days: int = Field(default=0, ge=0, le=365)
    max_lead_days: int = Field(default=7, ge=0, le=365)
    minimum_order: float = Field(default=0, ge=0, le=1e12)
    order_budget: float = Field(default=0, ge=0, le=1e12)
    available: bool = False
    restrictions_checked: bool = False
    recipe: str = Field(default="", max_length=6000)
    prototype_notes: str = Field(default="", max_length=6000)
    human_score: float | None = Field(default=None, ge=0, le=100)
    human_evidence: str = Field(default="", max_length=3000)


class Trial(Input):
    trial_date: str = Field(min_length=1, max_length=30)
    sales: int = Field(ge=0, le=1000000)
    respondents: int = Field(ge=1, le=1000000)
    satisfaction: float = Field(ge=1, le=5)
    actual_unit_cost: float = Field(ge=0, le=1e9)
    actual_price: float = Field(gt=0, le=1e9)
    safety_checked: bool = False
    notes: str = Field(min_length=1, max_length=6000)


class Approval(Input):
    approved: bool
    reason: str = Field(min_length=10, max_length=3000)
    approver: str = Field(min_length=1, max_length=100)


class Area(Input):
    comparison_id: str
    commercial_area_id: str


class Store:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        with self.db() as db:
            for table in ("businesses", "candidates", "jobs", "reports", "connections"):
                db.execute(
                    f"CREATE TABLE IF NOT EXISTS {table} (id TEXT PRIMARY KEY, project_id TEXT, payload TEXT NOT NULL)"
                )
            db.execute(
                "CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, project_id TEXT, payload TEXT NOT NULL)"
            )
        for job in self.items("jobs"):
            if job["status"] in ("queued", "running"):
                job.update(
                    status="failed",
                    error="서버 재시작으로 중단. 성공 단계는 보존됨.",
                    updated_at=now(),
                )
                self.put("jobs", job)

    @contextmanager
    def db(self):
        with self.lock:
            db = sqlite3.connect(self.path, timeout=20)
            try:
                with db:
                    yield db
            finally:
                db.close()

    def put(self, table, item):
        with self.db() as db:
            db.execute(
                f"INSERT OR REPLACE INTO {table} VALUES (?,?,?)",
                (item["id"], item.get("project_id"), json.dumps(item, ensure_ascii=False)),
            )
        return item

    def get(self, table, id):
        with self.db() as db:
            row = db.execute(f"SELECT payload FROM {table} WHERE id=?", (id,)).fetchone()
        if not row:
            raise HTTPException(404, "저장 항목을 찾을 수 없습니다.")
        return json.loads(row[0])

    def items(self, table, pid=None):
        with self.db() as db:
            rows = db.execute(
                f"SELECT payload FROM {table}"
                + (" WHERE project_id=?" if pid else "")
                + " ORDER BY rowid DESC",
                (pid,) if pid else (),
            ).fetchall()
        return [json.loads(row[0]) for row in rows]

    def audit(self, pid, action, data):
        self.put(
            "audit", {"id": uid(), "project_id": pid, "at": now(), "action": action, "data": data}
        )


def cost(b, m):
    unit = m["ingredient_cost"] / (1 - m["waste_ratio"]) + m["packaging_cost"]
    checks = {
        "원가율": unit / m["sale_price"] <= b["max_cost_ratio"],
        "견적 확인": bool(m["supplier"] and m["quote_date"]),
        "공급 가능": m["available"],
        "납기": m["lead_days"] <= m["max_lead_days"],
        "주문 예산": m["minimum_order"] <= m["order_budget"],
        "설비·제외 재료 확인": m["restrictions_checked"],
    }
    labels = ["원가율", "견적 확인", "공급 가능", "납기", "주문 예산", "설비·제외 재료 확인"]
    checks = dict(zip(labels, checks.values()))
    return {
        "unit_cost": round(unit, 2),
        "cost_ratio": unit / m["sale_price"],
        "contribution": round(m["sale_price"] - unit, 2),
        "checks": checks,
        "passed": all(checks.values()),
        "version": "builder-cost-v1",
        "limitation": "인건비·임대료·세금 제외. 코드 계산 결과",
    }


def phrases(title):
    endings = r"(?:라떼|라테|케이크|초콜릿|쿠키|빵|떡|면|국수|파스타|덮밥|탕|찌개|샐러드|소스|크림|치즈|요거트|푸딩|버거|주스|쉐이크|가루|오일)"
    return sorted(set(re.findall(r"[가-힣A-Za-z][가-힣A-Za-z0-9]{1,15}" + endings, title)))


def rule_label(keyword):
    return (
        "음식 후보(규칙·미검토)"
        if re.search(
            r"음식|커피|라면|치킨|피자|떡|빵|케이크|쿠키|라떼|소스|치즈|파스타|초콜릿", keyword
        )
        else "근거 부족(규칙)"
    )


class Engine:
    def __init__(self, store):
        self.store = store
        self.tasks = set()

    def candidate(self, pid, cid):
        c = self.store.get("candidates", cid)
        if c["project_id"] != pid:
            raise HTTPException(404, "이 사업의 후보가 아닙니다.")
        return c

    def upsert(self, pid, keyword, evidence, run_id):
        cid = hashlib.sha256((pid + "|" + keyword.strip().casefold()).encode()).hexdigest()[:32]
        try:
            c = self.store.get("candidates", cid)
        except HTTPException:
            c = {
                "id": cid,
                "candidate_id": cid,
                "project_id": pid,
                "keyword": keyword,
                "created_at": now(),
                "favorite": False,
                "status": "evaluation_pending",
                "rule": rule_label(keyword),
                "evidence": [],
                "trials": [],
                "evaluations": [],
                "approvals": [],
            }
        existing = {e["evidence_id"] for e in c["evidence"]}
        changed = False
        for e in evidence:
            if e["evidence_id"] not in existing:
                c["evidence"].append(e)
                changed = True
        if changed and c.get("evaluation"):
            c["needs_reevaluation"] = True
            for approval in c.get("approvals", []):
                approval["valid"] = False
        c["run_id"] = run_id
        self.store.put("candidates", c)
        return c

    def connection(self, source, status, code=None):
        try:
            previous = self.store.get("connections", source)
        except HTTPException:
            previous = {}
        self.store.put(
            "connections",
            {
                "id": source,
                "status": status,
                "checked_at": now(),
                "last_success": now() if status == "ok" else previous.get("last_success"),
                "error": code,
            },
        )

    def collect_source(self, source, keywords):
        from app.food_sources.http import HttpClient
        from app.food_sources.sources.google_trends import GoogleTrendsCollector
        from app.food_sources.sources.naver_datalab import NaverDataLabCollector
        from app.food_sources.sources.naver_shopping_insight import NaverShoppingInsightCollector
        from app.food_sources.sources.youtube import YouTubeCollector

        cls = {
            "naver_datalab": NaverDataLabCollector,
            "naver_shopping_insight": NaverShoppingInsightCollector,
            "youtube": YouTubeCollector,
            "google_trends": GoogleTrendsCollector,
        }[source]
        cfg = {
            "client_id_env": "NAVER_CLIENT_ID",
            "client_secret_env": "NAVER_CLIENT_SECRET",
            "api_key_env": "YOUTUBE_API_KEY",
            "lookback_days": 30,
            "time_unit": "date",
            "category": "50000006",
            "max_keywords_per_run": 3,
            "max_results": 5,
            "lookback_hours": 720,
            "geo": "KR",
            "language": "ko",
        }
        result = cls(HttpClient(timeout_seconds=15, max_retries=0)).collect(
            cfg, keywords, "Asia/Seoul"
        )
        return result

    async def collect(self, job):
        request = job["request"]
        known_keywords = {c["keyword"] for c in self.store.items("candidates", job["project_id"])}
        for source in dict.fromkeys(request["sources"]):
            if self.store.get("jobs", job["id"])["status"] == "cancelled":
                return
            if source in job.get("successful_steps", []):
                continue
            job["progress"] = "수집: " + source
            self.store.put("jobs", job)
            try:
                result = await asyncio.to_thread(self.collect_source, source, request["keywords"])
                folder = PROJECT_ROOT / "data/integration/raw" / job["id"]
                folder.mkdir(parents=True, exist_ok=True)
                (folder / (source + "." + result.raw_extension)).write_bytes(result.raw_content)
                for observation in result.observations:
                    o = (
                        observation.to_dict()
                        if hasattr(observation, "to_dict")
                        else __import__("dataclasses").asdict(observation)
                    )
                    if o["keyword"] not in known_keywords and len(known_keywords) >= 30:
                        continue
                    known_keywords.add(o["keyword"])
                    evidence = {
                        **o,
                        "evidence_id": hashlib.sha256(
                            json.dumps(o, sort_keys=True, default=str).encode()
                        ).hexdigest(),
                        "run_id": job["id"],
                        "fact_type": "observed",
                        "normalization_scope": "request_batch",
                        "source_batch": job["id"] + ":" + source,
                        "is_demo": False,
                    }
                    self.upsert(job["project_id"], o["keyword"], [evidence], job["id"])
                    if source == "youtube" and request["discovery"]:
                        for name in phrases(o.get("title", ""))[:3]:
                            if len(self.store.items("candidates", job["project_id"])) < 30:
                                self.upsert(job["project_id"], name, [evidence], job["id"])
                job.setdefault("successful_steps", []).append(source)
                self.connection(source, "ok")
            except Exception as exc:  # noqa: BLE001 - external/job boundary; persist safe failure only
                error = safe_error(exc)
                job.setdefault("errors", {})[source] = error
                self.connection(source, "failed", error)
            if self.store.get("jobs", job["id"])["status"] == "cancelled":
                return
            self.store.put("jobs", job)

    def evaluate_sync(self, b, c):
        from typesafe_sdk import Choice, Noul, Score, TypeSafeClient

        lexicon = json.loads(
            (PROJECT_ROOT / "app/food_sources/lexicon.json").read_text(encoding="utf-8")
        )
        questions = {
            q["id"]: Choice(instructions=q.get("instructions"), criteria=q["criteria"])
            for q in lexicon["jev_questions"]
        }
        criteria = [
            "자료 부족 또는 적합 근거 없음",
            "적합성이 낮으며 큰 수정 필요",
            "일부 적합하나 검증 필요",
            "대체로 적합하고 소규모 검증 가능",
            "명확한 적합 근거가 충분함",
        ]
        for key, instruction in {
            "menu": "주어진 후보는 완성 메뉴 또는 식재료로 메뉴화 가능한가?",
            "brand": "후보가 사업의 브랜드와 고객층에 적합한가?",
            "operation": "후보가 사업의 설비와 조리시간에 적합한가?",
        }.items():
            questions[key] = Score(
                instructions=instruction + " 부족한 자료를 추정하여 채우지 말 것.",
                criteria=criteria,
            )
        if any(e.get("source") == "youtube" for e in c["evidence"]):
            questions["sns"] = Score(
                instructions="영상 근거에서 이 후보의 시각적 표현과 SNS 활용 가능성을 평가하라. 매출이나 바이럴 성공 확률이 아니다.",
                criteria=criteria,
            )
        questions["review"] = Noul(
            instructions="제공 근거에 명시적으로 추가 확인이 필요한 조리 또는 사업 적합성 조건이 있는가? 수치 계산과 필수 항목 검사는 제외한다."
        )
        state = {
            "business": b,
            "candidate": {"candidate_id": c["id"], "keyword": c["keyword"]},
            "evidence": c["evidence"][-12:],
            "limitations": [
                "전국 관심 지표는 상권 구매수요가 아님",
                "검증되지 않은 레시피·견적 추정 금지",
            ],
        }
        from typesafe_sdk._core.retry import RetryPolicy

        with TypeSafeClient(
            model="jev-1.13.0", timeout=25, retry=RetryPolicy(max_retries=0)
        ) as client:
            result = client.system_one(state=state, questions=questions)
        return {
            "status": "completed",
            "model": result.model,
            "answers": {k: v.model_dump() for k, v in result.answers.items()},
            "criteria_version": "integration-rubric-v1",
            "questions": {k: v.model_dump() for k, v in questions.items()},
            "input_hash": hashlib.sha256(
                json.dumps(state, sort_keys=True, ensure_ascii=False).encode()
            ).hexdigest(),
            "at": now(),
            "evidence_ids": [e["evidence_id"] for e in state["evidence"]],
            "input_state": state,
            "usage": result.usage.model_dump() if result.usage else None,
        }

    async def evaluate(self, job):
        pid = job["project_id"]
        b = self.store.get("businesses", pid)
        c = self.candidate(pid, job["request"]["candidate_id"])
        try:
            conditions = dict(b["conditions"])
            if b.get("selected_area"):
                conditions["selected_area"] = {
                    k: v for k, v in b["selected_area"].items() if k != "snapshot"
                }
            result = await asyncio.to_thread(self.evaluate_sync, conditions, c)
            result["business_revision"] = b["revision"]
            self.connection("jev", "ok")
        except Exception as exc:  # noqa: BLE001 - external/job boundary; persist safe failure only
            result = {
                "status": "failed",
                "error": safe_error(exc),
                "at": now(),
                "business_revision": b["revision"],
            }
            job["errors"] = {"jev": result["error"]}
            self.connection("jev", "failed", result["error"])
        with self.store.lock:
            c = self.candidate(pid, c["id"])
            c["evaluations"].append(result)
            c["evaluation"] = result
            c["needs_reevaluation"] = (
                result["status"] != "completed"
                or self.store.get("businesses", pid)["revision"] != b["revision"]
            )
            self.store.put("candidates", c)

    async def features(self, job):
        from app.food_features import compute_series_features

        if self.store.get("jobs", job["id"])["status"] == "cancelled":
            return
        for c in self.store.items("candidates", job["project_id"]):
            groups = {}
            for e in c["evidence"]:
                if (
                    e.get("run_id") != job["id"]
                    or e.get("value") is None
                    or not e.get("period_start")
                ):
                    continue
                key = e["source"] + ":" + e["source_batch"]
                groups.setdefault(key, []).append((e["period_start"], e["value"]))
            if groups:
                c.setdefault("feature_history", []).append(
                    {
                        "run_id": job["id"],
                        "at": now(),
                        "version": "radar-series-v1",
                        "groups": {
                            key: compute_series_features(points, [3, 7], 0.5)
                            for key, points in groups.items()
                        },
                    }
                )
                self.store.put("candidates", c)

    async def run(self, job):
        try:
            if self.store.get("jobs", job["id"])["status"] == "cancelled":
                return
            job.update(status="running", updated_at=now())
            self.store.put("jobs", job)
            first = Stage(self, "collect" if job["kind"] == "collect" else "evaluate")
            finish = Finish(self)
            builder = WorkflowBuilder(start_executor=first)
            if job["kind"] == "collect":
                features = Stage(self, "features")
                builder.add_edge(first, features).add_edge(features, finish)
            else:
                builder.add_edge(first, finish)
            await builder.build().run(job)
        except Exception as exc:  # noqa: BLE001 - external/job boundary; persist safe failure only
            if self.store.get("jobs", job["id"])["status"] != "cancelled":
                job.update(status="failed", error=safe_error(exc), updated_at=now())
                self.store.put("jobs", job)

    def submit(self, pid, kind, request, retry=None):
        self.store.get("businesses", pid)
        with self.store.lock:
            for old in self.store.items("jobs", pid):
                if old["status"] in ("queued", "running"):
                    raise HTTPException(409, "이 사업에서 실행 중인 작업이 있습니다.")
            job = {
                "id": uid(),
                "run_id": None,
                "project_id": pid,
                "kind": kind,
                "request": request,
                "status": "queued",
                "created_at": now(),
                "errors": {},
                "successful_steps": [],
            }
            job["run_id"] = job["id"]
            if retry:
                job.update(
                    successful_steps=retry.get("successful_steps", []),
                    retry_of=retry["id"],
                    attempt=retry.get("attempt", 0) + 1,
                )
            self.store.put("jobs", job)
            task = asyncio.create_task(self.run(job))
            self.tasks.add(task)
            task.add_done_callback(self.tasks.discard)
        return job


class Stage(Executor):
    def __init__(self, engine, stage):
        super().__init__(id="integration-" + stage)
        self.engine = engine
        self.stage = stage

    @handler
    async def handle(self, job: dict, ctx: WorkflowContext[dict]) -> None:
        await getattr(self.engine, self.stage)(job)
        await ctx.send_message(job)


class Finish(Executor):
    def __init__(self, engine):
        super().__init__(id="integration-result")
        self.engine = engine

    @handler
    async def handle(self, job: dict, ctx: WorkflowContext[Never, dict]) -> None:
        if self.engine.store.get("jobs", job["id"])["status"] != "cancelled":
            errors = job.get("errors", {})
            success = bool(job.get("successful_steps")) or (
                job["kind"] == "evaluate" and not errors
            )
            job.update(
                status=("partial" if success else "failed") if errors else "completed",
                updated_at=now(),
            )
            self.engine.store.put("jobs", job)
        await ctx.yield_output(job)


def safe_error(exc):
    # Never persist provider bodies, request URLs or exception text containing keys.
    code = getattr(exc, "status_code", None)
    match = re.search(r"HTTP (\d{3})", str(exc))
    code = code or (match.group(1) if match else None)
    return (
        f"HTTP {code}: 인증·권한·할당량·요청 조건 확인"
        if code
        else f"{type(exc).__name__}: 네트워크·시간초과·응답 형식 확인"
    )


def install_strategy(app, db_path=None):
    load_credentials()
    store = Store(db_path or PROJECT_ROOT / "data/runtime/strategy.sqlite3")
    engine = Engine(store)
    app.state.strategy = engine

    @app.get("/strategy")
    def home():
        return FileResponse(PROJECT_ROOT / "app/templates/strategy.html")

    @app.get("/api/strategy/settings")
    def settings():
        return {
            "credentials": load_credentials(),
            "connections": store.items("connections"),
            "limits": {
                "keywords": 3,
                "youtube_results_per_keyword": 5,
                "automatic_retries": 0,
                "manual_retries": 2,
                "jev_candidates_per_job": 1,
            },
            "model": "jev-1.13.0",
            "google_trends": "공개 RSS, YouTube 키와 별개",
        }

    @app.get("/api/strategy/manual", response_class=PlainTextResponse)
    def manual():
        return (PROJECT_ROOT / "docs/integration-guide.md").read_text(encoding="utf-8")

    @app.get("/api/strategy/projects")
    def projects():
        return store.items("businesses")

    @app.post("/api/strategy/projects", status_code=201)
    def create(body: Business):
        p = {
            "id": uid(),
            "conditions": body.model_dump(),
            "revision": 1,
            "created_at": now(),
            "updated_at": now(),
        }
        store.put("businesses", p)
        store.audit(p["id"], "created", body.model_dump())
        return p

    @app.put("/api/strategy/projects/{pid}")
    def update(pid: str, body: Business):
        with store.lock:
            p = store.get("businesses", pid)
            if p["conditions"] != body.model_dump():
                p.update(conditions=body.model_dump(), revision=p["revision"] + 1, updated_at=now())
                store.put("businesses", p)
                for c in store.items("candidates", pid):
                    c["needs_reevaluation"] = True
                    for a in c.get("approvals", []):
                        a["valid"] = False
                    store.put("candidates", c)
                store.audit(pid, "conditions_changed", body.model_dump())
            return p

    @app.get("/api/strategy/projects/{pid}")
    def detail(pid: str):
        reports = [
            {k: v for k, v in report.items() if k not in ("markdown", "snapshot")}
            for report in store.items("reports", pid)
        ]
        return {
            "project": store.get("businesses", pid),
            "candidates": store.items("candidates", pid),
            "jobs": store.items("jobs", pid),
            "reports": reports,
            "audit": store.items("audit", pid),
        }

    @app.post("/api/strategy/projects/{pid}/area")
    def area(pid: str, body: Area):
        from app.storage import ComparisonNotFoundError

        p = store.get("businesses", pid)
        try:
            comparison = app.state.repository.get(body.comparison_id)
        except ComparisonNotFoundError:
            raise HTTPException(404, "상권 비교 이력을 찾을 수 없습니다.") from None
        if body.commercial_area_id not in {
            c["commercial_area_id"] for c in comparison.get("request", {}).get("candidates", [])
        }:
            raise HTTPException(400, "비교 결과에 없는 상권입니다.")
        p["selected_area"] = {
            "comparison_id": body.comparison_id,
            "commercial_area_id": body.commercial_area_id,
            "snapshot": comparison,
            "at": now(),
        }
        p["revision"] += 1
        store.put("businesses", p)
        for c in store.items("candidates", pid):
            c["needs_reevaluation"] = True
            for a in c.get("approvals", []):
                a["valid"] = False
            store.put("candidates", c)
        store.audit(pid, "area_selected", body.model_dump())
        return p

    @app.post("/api/strategy/projects/{pid}/import")
    def import_saved(pid: str):
        store.get("businesses", pid)
        path = PROJECT_ROOT / "data/integration/snapshots/trend-mvp.json"
        if not path.exists():
            raise HTTPException(404, "이전한 트렌드 자료가 없습니다.")
        data = json.loads(path.read_text(encoding="utf-8"))
        rid = "legacy-trend-" + str(data.get("as_of"))
        for old in data.get("candidates", []):
            evidence = []
            for i, e in enumerate(old.get("evidence", [])):
                evidence.append(
                    {
                        **e,
                        "evidence_id": rid + ":" + old["id"] + ":" + str(i),
                        "source": "youtube",
                        "fact_type": "observed",
                        "run_id": rid,
                        "is_demo": False,
                    }
                )
            for source in ("search", "shopping"):
                if old.get(source):
                    evidence.append(
                        {
                            "evidence_id": rid + ":" + old["id"] + ":" + source,
                            "source": source,
                            "data": old[source],
                            "observed_at": data["as_of"],
                            "normalization_scope": "single_keyword_request",
                            "fact_type": "observed",
                            "run_id": rid,
                            "is_demo": False,
                        }
                    )
            c = engine.upsert(pid, old["name"], evidence, rid)
            c["legacy_id"] = old["id"]
            store.put("candidates", c)
        store.audit(
            pid,
            "import_trend_snapshot",
            {"as_of": data.get("as_of"), "count": len(data.get("candidates", []))},
        )
        return detail(pid)

    @app.post("/api/strategy/projects/{pid}/collect", status_code=202)
    async def collect(pid: str, body: Collection):
        if any(not k.strip() or len(k) > 100 for k in body.keywords):
            raise HTTPException(400, "검색어는 1~100자입니다.")
        if not body.sources:
            raise HTTPException(400, "출처를 선택하세요.")
        return engine.submit(pid, "collect", body.model_dump())

    @app.post("/api/strategy/projects/{pid}/candidates/{cid}/evaluate", status_code=202)
    async def evaluate(pid: str, cid: str):
        engine.candidate(pid, cid)
        return engine.submit(pid, "evaluate", {"candidate_id": cid})

    @app.post("/api/strategy/projects/{pid}/candidates/{cid}/favorite")
    def favorite(pid: str, cid: str):
        with store.lock:
            c = engine.candidate(pid, cid)
            c["favorite"] = not c["favorite"]
            return store.put("candidates", c)

    @app.put("/api/strategy/projects/{pid}/candidates/{cid}/menu")
    def menu(pid: str, cid: str, body: Menu):
        with store.lock:
            p = store.get("businesses", pid)
            c = engine.candidate(pid, cid)
            c["menu"] = body.model_dump()
            c["cost"] = cost(p["conditions"], c["menu"])
            c["menu_revision"] = p["revision"]
            c["draft"] = (
                f"{c['keyword']} 활용 메뉴 가설: {p['conditions']['brand']}. 재료량·조리법·알레르기·설비 적합성을 시제품으로 확인하세요."
            )
            c["status"] = "prototype_pending" if c["cost"]["passed"] else "conditions_failed"
            if body.human_score is not None and len(body.human_evidence.strip()) >= 10:
                c["human_review"] = {
                    "score": body.human_score,
                    "evidence": body.human_evidence,
                    "business_revision": p["revision"],
                    "at": now(),
                }
                c["needs_reevaluation"] = False
            for a in c["approvals"]:
                a["valid"] = False
            store.put("candidates", c)
            store.audit(
                pid, "menu_saved", {"candidate_id": cid, "menu": c["menu"], "cost": c["cost"]}
            )
            return c

    @app.post("/api/strategy/projects/{pid}/candidates/{cid}/trials")
    def trial(pid: str, cid: str, body: Trial):
        with store.lock:
            p = store.get("businesses", pid)
            c = engine.candidate(pid, cid)
            if not c.get("cost", {}).get("passed") or c.get("menu_revision") != p["revision"]:
                raise HTTPException(409, "현재 조건으로 원가·조달 검토를 먼저 통과해야 합니다.")
            t = {
                **body.model_dump(),
                "id": uid(),
                "at": now(),
                "business_revision": p["revision"],
                "menu_hash": hashlib.sha256(
                    json.dumps(c["menu"], sort_keys=True).encode()
                ).hexdigest(),
            }
            t["passed"] = (
                t["sales"] >= 30
                and t["satisfaction"] >= 4
                and t["safety_checked"]
                and t["actual_unit_cost"] / t["actual_price"] <= p["conditions"]["max_cost_ratio"]
            )
            c["trials"].append(t)
            c["status"] = "human_approval_pending" if t["passed"] else "trial_failed"
            store.put("candidates", c)
            store.audit(pid, "trial_saved", {"candidate_id": cid, **t})
            return c

    @app.post("/api/strategy/projects/{pid}/candidates/{cid}/approval")
    def approval(pid: str, cid: str, body: Approval):
        with store.lock:
            p = store.get("businesses", pid)
            c = engine.candidate(pid, cid)
            if body.approved:
                t = c["trials"][-1] if c["trials"] else {}
                menu_hash = hashlib.sha256(
                    json.dumps(c.get("menu"), sort_keys=True).encode()
                ).hexdigest()
                if (
                    not t.get("passed")
                    or t.get("business_revision") != p["revision"]
                    or t.get("menu_hash") != menu_hash
                    or c.get("needs_reevaluation")
                ):
                    raise HTTPException(409, "현재 조건의 재평가·시험 통과가 필요합니다.")
            c["approvals"].append(
                {
                    **body.model_dump(),
                    "at": now(),
                    "valid": True,
                    "business_revision": p["revision"],
                }
            )
            store.put("candidates", c)
            store.audit(pid, "human_decision", {"candidate_id": cid, **body.model_dump()})
            return c

    @app.get("/api/strategy/jobs/{jid}")
    def job(jid: str):
        return store.get("jobs", jid)

    @app.post("/api/strategy/jobs/{jid}/cancel")
    def cancel(jid: str):
        with store.lock:
            j = store.get("jobs", jid)
            if j["status"] not in ("queued", "running"):
                raise HTTPException(409, "진행 중인 작업만 취소할 수 있습니다.")
            j.update(status="cancelled", updated_at=now())
            return store.put("jobs", j)

    @app.post("/api/strategy/jobs/{jid}/retry", status_code=202)
    async def retry(jid: str):
        j = store.get("jobs", jid)
        if j["status"] not in ("failed", "partial", "cancelled") or j.get("attempt", 0) >= 2:
            raise HTTPException(409, "재시도할 수 없는 상태 또는 2회 상한입니다.")
        return engine.submit(j["project_id"], j["kind"], j["request"], retry=j)

    @app.post("/api/strategy/projects/{pid}/reports")
    def report(pid: str):
        snapshot = detail(pid)
        p = snapshot["project"]
        lines = [
            "# 외식 창업·메뉴 전략 통합 보고서",
            f"생성: {now()} / 조건 버전: {p['revision']}",
            "## 사업 조건",
            json.dumps(p["conditions"], ensure_ascii=False, indent=2),
            "## 상권 근거",
            json.dumps(p.get("selected_area", {"status": "미선택"}), ensure_ascii=False, indent=2),
            "## 메뉴·트렌드·시험 기록",
        ]
        for c in snapshot["candidates"]:
            lines.extend(["### " + c["keyword"], json.dumps(c, ensure_ascii=False, indent=2)])
        lines.extend(
            [
                "## 미확인 항목과 다음 행동",
                "전국 관심 지수는 판매량·지역 구매수요가 아닙니다. Jev 점수와 confidence는 성공확률이 아닙니다.",
                "실제 레시피·알레르기·현장 비용·조달·시험 근거를 확인하고 재평가가 필요한 후보를 검토하세요.",
            ]
        )
        r = {
            "id": uid(),
            "project_id": pid,
            "at": now(),
            "revision": p["revision"],
            "markdown": "\n\n".join(lines),
            "snapshot": snapshot,
        }
        store.put("reports", r)
        return r

    @app.get("/api/strategy/reports/{rid}", response_class=PlainTextResponse)
    def download(rid: str):
        return PlainTextResponse(
            store.get("reports", rid)["markdown"],
            headers={"Content-Disposition": f'attachment; filename="strategy-{rid}.md"'},
        )

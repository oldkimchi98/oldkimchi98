from __future__ import annotations

import asyncio
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Never

import agent_framework
from agent_framework import (
    Executor,
    FileCheckpointStorage,
    WorkflowBuilder,
    WorkflowContext,
    handler,
)

from app.benchmarks import enrich
from app.data import CommercialAreaDataAdapter
from app.report import (
    PROMPT_VERSION,
    maybe_generate_llm_narrative,
    render_comparison_report,
    verify_report_evidence,
    verify_structured_evidence,
)
from app.scoring import (
    CALCULATION_VERSION,
    analyze_candidate,
    compare_candidates,
    create_field_visit_checklist,
    make_evidence,
    normalize_requested_weights,
)


def _now() -> str:
    return datetime.now(UTC).isoformat()


class RequestNormalizationExecutor(Executor):
    def __init__(self, comparison_id: str):
        super().__init__(id="request-normalization")
        self.comparison_id = comparison_id

    @handler
    async def normalize(
        self, request: dict[str, Any], ctx: WorkflowContext[dict[str, Any]]
    ) -> None:
        ids = [candidate["commercial_area_id"] for candidate in request["candidates"]]
        if not 3 <= len(ids) <= 7:
            raise ValueError("후보 상권은 세 곳 이상 일곱 곳 이하여야 합니다.")
        if len(ids) != len(set(ids)):
            raise ValueError("후보 상권은 중복될 수 없습니다.")
        if request["total_budget"] <= 0:
            raise ValueError("총예산은 양수여야 합니다.")
        requested = normalize_requested_weights(request["weights"])
        if request.get("comparison_mode", "automatic") == "automatic":
            requested = {
                "demand": 1 / 3,
                "competition": 1 / 3,
                "stability": 1 / 3,
                "affordability": 0.0,
            }
        request_evidence = [
            make_evidence(
                candidate_id=None,
                metric="total_budget",
                value=request["total_budget"],
                unit="KRW",
                period=request["year_quarter"],
                source_name="사용자 입력",
                source_url=None,
                published_at=_now(),
                is_demo_data=False,
            )
        ]
        if request.get("exclude_cost"):
            request_evidence = []
            requested["affordability"] = 0
            total = sum(requested.values())
            if total <= 0: raise ValueError("세 비교 항목의 중요도 합계가 양수여야 합니다.")
            requested = {k: v/total for k,v in requested.items()}
        for name, value in requested.items():
            request_evidence.append(
                make_evidence(
                    candidate_id=None,
                    metric=f"requested_weight_{name}",
                    value=round(value * 100, 6),
                    unit="percent",
                    period=request["year_quarter"],
                    source_name="고급 설정 사용자 입력"
                    if request.get("comparison_mode") == "custom"
                    else "자동 비교의 동일 비중 참고 요약",
                    source_url=None,
                    published_at=_now(),
                    is_demo_data=False,
                )
            )
        await ctx.send_message(
            {
                "comparison_id": self.comparison_id,
                "request": request,
                "requested_weights": requested,
                "request_evidence": request_evidence,
                "trace": [{"stage": "request_normalization", "at": _now()}],
            }
        )


class DataQualityExecutor(Executor):
    def __init__(self, adapter: CommercialAreaDataAdapter):
        super().__init__(id="data-quality-validation")
        self.adapter = adapter

    @handler
    async def validate(self, payload: dict[str, Any], ctx: WorkflowContext[dict[str, Any]]) -> None:
        request = payload["request"]
        if request["year_quarter"] not in self.adapter.periods():
            raise ValueError("요청한 기준 분기가 데이터에 없습니다.")
        industry_map = {
            item["code"]: item["name"] for item in self.adapter.industries(request["year_quarter"])
        }
        if request["industry_code"] not in industry_map:
            raise ValueError("요청한 기준 분기에 해당 업종 데이터가 없습니다.")
        payload["industry"] = {
            "code": request["industry_code"],
            "name": industry_map[request["industry_code"]],
        }
        payload["trace"].append(
            {
                "stage": "data_quality_validation",
                "at": _now(),
                "data_version": self.adapter.data_version,
            }
        )
        await ctx.send_message(payload)


class CandidateAnalysisExecutor(Executor):
    def __init__(self, slot: int, adapter: CommercialAreaDataAdapter):
        super().__init__(id=f"candidate-analysis-{slot}")
        self.slot = slot
        self.adapter = adapter

    @handler
    async def analyze(self, payload: dict[str, Any], ctx: WorkflowContext[dict[str, Any]]) -> None:
        start = time.perf_counter()
        candidates = payload["request"]["candidates"]
        if self.slot >= len(candidates):
            await asyncio.sleep(0)
            await ctx.send_message(
                {"slot": self.slot, "skip": True, "started": start, "finished": time.perf_counter()}
            )
            return
        candidate_input = candidates[self.slot]
        history = await asyncio.to_thread(
            self.adapter.load_candidate_history,
            candidate_input["commercial_area_id"],
            payload["request"]["industry_code"],
            payload["request"]["year_quarter"],
        )
        result = analyze_candidate(
            history=history,
            candidate_input=candidate_input,
            requested_period=payload["request"]["year_quarter"],
            data_version=self.adapter.data_version,
            is_demo_data=self.adapter.is_demo_data,
        )
        enrich(result, history)
        if hasattr(self.adapter, "load_area_identity"):
            identity = await asyncio.to_thread(self.adapter.load_area_identity, candidate_input["commercial_area_id"], payload["request"]["year_quarter"])
            if identity:
                result.update(identity)
                if result.get("ranking_status") == "excluded":
                    result["risks"] = ["선택 업종·기준 분기의 매출·점포 자료가 없어 점수 비교에서 제외했습니다. 점포가 없다는 의미는 아닙니다."]
                    result["items_to_verify"] = ["주변 점포 지도와 현장방문으로 경쟁점·고객 흐름·접근성을 확인하세요."]

        await asyncio.sleep(0)
        await ctx.send_message(
            {
                "slot": self.slot,
                "skip": False,
                "candidate": result,
                "payload": payload,
                "started": start,
                "finished": time.perf_counter(),
            }
        )


def _max_parallel(intervals: list[tuple[float, float]]) -> int:
    events: list[tuple[float, int]] = []
    for start, finish in intervals:
        events.extend([(start, 1), (finish, -1)])
    active = maximum = 0
    for _, change in sorted(events, key=lambda item: (item[0], -item[1])):
        active += change
        maximum = max(maximum, active)
    return maximum


class DeterministicComparisonExecutor(Executor):
    def __init__(self, adapter: CommercialAreaDataAdapter):
        super().__init__(id="deterministic-comparison")
        self.adapter = adapter

    @handler
    async def compare(
        self, messages: list[dict[str, Any]], ctx: WorkflowContext[dict[str, Any]]
    ) -> None:
        active = sorted(
            (message for message in messages if not message["skip"]), key=lambda item: item["slot"]
        )
        if not active:
            raise ValueError("분석할 후보가 없습니다.")
        payload = active[0]["payload"]
        expected = [item["commercial_area_id"] for item in payload["request"]["candidates"]]
        actual = [item["candidate"]["commercial_area_id"] for item in active]
        if actual != expected:
            raise RuntimeError("병렬 분석 결과와 입력 후보 식별자가 일치하지 않습니다.")
        reference_histories = await asyncio.to_thread(
            self.adapter.load_reference_histories,
            payload["request"]["industry_code"],
            payload["request"]["year_quarter"],
        )
        references = []
        for area, history in reference_histories.items():
            peer = analyze_candidate(
                history=history,
                candidate_input={"commercial_area_id": area},
                requested_period=payload["request"]["year_quarter"],
                data_version=self.adapter.data_version,
                is_demo_data=self.adapter.is_demo_data,
            )
            enrich(peer, history)
            references.append(peer)
        comparison = compare_candidates(
            [item["candidate"] for item in active],
            payload["requested_weights"],
            payload["request"]["total_budget"],
            payload["request"]["year_quarter"],
            reference_candidates=references,
            comparison_mode=payload["request"].get("comparison_mode", "automatic"),
            exclude_cost=payload["request"].get("exclude_cost", False),
        )
        from app.site_comparison import attach_analogues, attach_location_scores
        attach_analogues(comparison["candidates"], references)
        attach_location_scores(comparison["candidates"])
        intervals = [(item["started"], item["finished"]) for item in active]
        parallelism = _max_parallel(intervals)
        result = {
            "comparison_id": payload["comparison_id"],
            "industry": payload["industry"],
            "reference_period": payload["request"]["year_quarter"],
            "calculation_version": CALCULATION_VERSION,
            "data_version": self.adapter.data_version,
            "is_demo_data": any(item["candidate"]["is_demo_data"] for item in active),
            "request": payload["request"],
            "request_evidence": payload["request_evidence"],
            **comparison,
            "field_visit_checklist": create_field_visit_checklist(),
            "limitations": [
                "동일 업종·동일 분기의 전체 상권 상대 비교이며 개별 점포의 성과 예측이 아닙니다.",
                "공개 추정매출은 실제 점포 매출 또는 순이익이 아닙니다.",
                "인구·집객시설은 입지 설명용이며 고유 고객 수나 실제 비용을 뜻하지 않습니다. 원천 공개일과 경계 일관성은 별도 확인이 필요합니다.",
            ],
            "workflow": {
                "framework": "Microsoft Agent Framework",
                "framework_version": agent_framework.__version__,
                "builder": "WorkflowBuilder",
                "pattern": "fan-out/fan-in",
                "candidate_workers": len(active),
                "max_observed_parallelism": parallelism,
                "parallel_execution_observed": parallelism > 1,
                "trace": payload["trace"]
                + [{"stage": "concurrent_candidate_analysis", "at": _now()}],
            },
            "created_at": _now(),
        }
        await ctx.send_message(result)


class EvidenceVerificationExecutor(Executor):
    def __init__(self):
        super().__init__(id="evidence-verification")

    @handler
    async def verify(self, result: dict[str, Any], ctx: WorkflowContext[dict[str, Any]]) -> None:
        verification = verify_structured_evidence(result)
        if not verification["valid"]:
            raise RuntimeError("구조화 근거 검증 실패: " + "; ".join(verification["errors"]))
        result["evidence_verification"] = verification
        result["workflow"]["trace"].append({"stage": "evidence_verification", "at": _now()})
        await ctx.send_message(result)


class NarrativeReportExecutor(Executor):
    def __init__(self, provider: str, model: str):
        super().__init__(id="narrative-report")
        self.provider = provider
        self.model = model

    @handler
    async def render(
        self, result: dict[str, Any], ctx: WorkflowContext[Never, dict[str, Any]]
    ) -> None:
        narrative, llm = await maybe_generate_llm_narrative(result, self.provider, self.model)
        result["llm"] = llm
        result["prompt_version"] = PROMPT_VERSION if llm["status"] == "generated" else None
        result["llm_model"] = llm.get("model") if llm["status"] == "generated" else None
        report = render_comparison_report(result, narrative)
        verification = verify_report_evidence(report, result)
        if not verification["valid"]:
            raise RuntimeError("보고서 근거 검증 실패: " + "; ".join(verification["errors"]))
        result["report_verification"] = verification
        result["workflow"]["trace"].append({"stage": "report_generation", "at": _now()})
        await ctx.yield_output({"result": result, "report_markdown": report})


async def run_comparison_workflow(
    *,
    request: dict[str, Any],
    comparison_id: str,
    adapter: CommercialAreaDataAdapter,
    checkpoint_root: Path,
    agent_provider: str = "none",
    openai_model: str = "gpt-4.1-mini",
) -> dict[str, Any]:
    try:
        uuid.UUID(comparison_id)
    except ValueError as exc:
        raise ValueError("comparison_id가 UUID 형식이 아닙니다.") from exc
    checkpoint_path = checkpoint_root / comparison_id
    checkpoint_path.mkdir(parents=True, exist_ok=True)
    checkpoint_storage = FileCheckpointStorage(checkpoint_path)
    normalizer = RequestNormalizationExecutor(comparison_id)
    quality = DataQualityExecutor(adapter)
    workers = [CandidateAnalysisExecutor(index, adapter) for index in range(7)]
    comparison = DeterministicComparisonExecutor(adapter)
    evidence = EvidenceVerificationExecutor()
    report = NarrativeReportExecutor(agent_provider, openai_model)
    workflow = (
        WorkflowBuilder(
            start_executor=normalizer,
            name=f"commercial-area-comparison-{comparison_id}",
            description="후보 상권 데이터 검증, 병렬 분석, 결정론적 비교, 근거 검증, 보고서 생성",
            checkpoint_storage=checkpoint_storage,
            output_from=[report],
        )
        .add_edge(normalizer, quality)
        .add_fan_out_edges(quality, workers)
        .add_fan_in_edges(workers, comparison)
        .add_edge(comparison, evidence)
        .add_edge(evidence, report)
        .build()
    )
    run_result = await workflow.run(request)
    outputs = run_result.get_outputs()
    if len(outputs) != 1:
        raise RuntimeError("워크플로가 정확히 하나의 최종 결과를 생성하지 않았습니다.")
    return outputs[0]


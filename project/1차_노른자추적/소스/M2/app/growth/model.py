from __future__ import annotations

import json
import math
from pathlib import Path
from statistics import mean

from app.growth.data import (
    FEATURE_VERSION,
    Panel,
    content_version,
    feature_vector,
    period_end,
    period_index,
    period_name,
)

MODEL_CONTRACT = "growth-model-v1"
THRESHOLD = math.log1p(0.02)  # Disclosed business threshold; not tuned on test data.
BASELINES = ("last_change", "yearly", "trend", "sales_rank", "rule_score")


def run_growth_baseline(features: dict, method: str) -> float:
    if method == "last_change":
        return features["last_change"]
    if method == "yearly":
        return features["yearly"] / 4  # Annual log change converted to quarterly rate.
    if method == "trend":
        return features["trend"]
    raise ValueError("규모 순위와 규칙 점수는 회귀 예측값이 아닙니다.")


def solve(matrix, vector):
    augmented = [list(row) + [y] for row, y in zip(matrix, vector)]
    n = len(vector)
    for i in range(n):
        pivot = max(range(i, n), key=lambda j: abs(augmented[j][i]))
        augmented[i], augmented[pivot] = augmented[pivot], augmented[i]
        if abs(augmented[i][i]) < 1e-12:
            raise ValueError("특이행렬")
        value = augmented[i][i]
        augmented[i] = [v / value for v in augmented[i]]
        for j in range(n):
            if i != j:
                factor = augmented[j][i]
                augmented[j] = [a - factor * b for a, b in zip(augmented[j], augmented[i])]
    return [row[-1] for row in augmented]


def fit_ridge(samples: list[dict], alpha: float = 10) -> dict:
    values = [s["features"]["values"] for s in samples]
    means = [mean(column) for column in zip(*values)]
    scales = [
        math.sqrt(mean((row[j] - means[j]) ** 2 for row in values)) or 1 for j in range(len(means))
    ]
    x = [[1] + [(v - m) / s for v, m, s in zip(row, means, scales)] for row in values]
    n = len(x[0])
    matrix = [
        [sum(row[i] * row[j] for row in x) + (alpha if i == j and i > 0 else 0) for j in range(n)]
        for i in range(n)
    ]
    target = [sum(row[i] * sample["target"] for row, sample in zip(x, samples)) for i in range(n)]
    return {
        "means": means,
        "scales": scales,
        "coefficients": solve(matrix, target),
        "alpha": alpha,
        "fit_origin_max": max(s["origin"] for s in samples),
        "fit_label_published_max": max(s["target_published_at"] for s in samples),
    }


def predict_ridge(features: dict, model: dict) -> float:
    x = [1] + [(v - m) / s for v, m, s in zip(features["values"], model["means"], model["scales"])]
    return sum(a * b for a, b in zip(x, model["coefficients"]))


def supervised_samples(panel: Panel) -> list[dict]:
    # Snapshots are reconstructed separately at every origin; labels are never features.
    samples = []
    catalog = panel.catalog()
    for origin in catalog["periods"]:
        cutoff = period_end(origin)
        for industry in catalog["industries"]:
            groups = panel.snapshot(industry["code"], origin, cutoff)
            for area, history in groups.items():
                features = feature_vector(history)
                if not features:
                    continue
                target_period = period_name(period_index(origin) + 1)
                targets = [
                    r
                    for r in panel.rows
                    if r.commercial_area_id == area
                    and r.industry_code == industry["code"]
                    and r.year_quarter == target_period
                    and r.estimated_sales is not None
                ]
                # First release is the evaluation label, not a later revision.
                if not targets:
                    continue
                origin_rows = [
                    r
                    for r in panel.rows
                    if r.commercial_area_id == area
                    and r.industry_code == industry["code"]
                    and r.year_quarter == origin
                    and r.estimated_sales is not None
                ]
                if not origin_rows or history[-1].year_quarter != period_name(
                    period_index(origin) - 1
                ):
                    continue
                # Origin-quarter sales are retrospective LABELS, never inference inputs.
                origin_row = min(origin_rows, key=lambda r: r.published_at)
                target = min(targets, key=lambda r: r.published_at)
                last = history[-1]
                samples.append(
                    {
                        "origin": origin,
                        "area": area,
                        "industry": industry["code"],
                        "region": last.district_code,
                        "features": features,
                        "target": math.log1p(target.estimated_sales)
                        - math.log1p(origin_row.estimated_sales),
                        "base_sales": origin_row.estimated_sales,
                        "observed_sales": last.estimated_sales,
                        "actual_sales": target.estimated_sales,
                        "target_published_at": max(
                            target.published_at, origin_row.published_at
                        ).isoformat(),
                    }
                )
    return samples


def forecast_value(sample: dict, method: str, ridge: dict):
    if method == "ridge":
        return predict_ridge(sample["features"], ridge)
    if method == "sales_rank":
        return math.log1p(sample["observed_sales"])
    if method == "rule_score":
        return sample["features"]["trend"] - sample["features"]["volatility"]
    return run_growth_baseline(sample["features"], method)


def evaluate(samples: list[dict], method: str, ridge: dict, k: int = 5) -> dict:
    predictions = [forecast_value(s, method, ridge) for s in samples]
    errors = [p - s["target"] for p, s in zip(predictions, samples)]
    regression = method not in {"sales_rank", "rule_score"}
    positives = [s["target"] > THRESHOLD for s in samples]
    calls = [p > THRESHOLD for p in predictions]
    tp = sum(a and b for a, b in zip(calls, positives))
    fp = sum(a and not b for a, b in zip(calls, positives))
    fn = sum(not a and b for a, b in zip(calls, positives))
    tn = len(samples) - tp - fp - fn
    precision = tp / (tp + fp) if tp + fp else 0
    recall = tp / (tp + fn) if tp + fn else 0
    ranked = sorted(zip(predictions, positives), reverse=True)
    hits = 0
    average_precision = 0
    for index, (_, yes) in enumerate(ranked, 1):
        hits += int(yes)
        if yes:
            average_precision += hits / index
    average_precision /= sum(positives) or 1
    groups = {}
    for sample, prediction in zip(samples, predictions):
        groups.setdefault((sample["origin"], sample["industry"]), []).append((sample, prediction))
    ranking = []
    selected_sets = {}
    for (origin, industry), group in sorted(groups.items()):
        top = sorted(group, key=lambda pair: (-pair[1], pair[0]["area"]))[:k]
        actual_positive = sum(s["target"] > THRESHOLD for s, _ in group)
        selected_positive = sum(s["target"] > THRESHOLD for s, _ in top)
        p = selected_positive / len(top)
        base = actual_positive / len(group)
        gains = [max(s["target"], 0) for s, _ in top]
        ideal = sorted([max(s["target"], 0) for s, _ in group], reverse=True)[:k]
        dcg = sum(g / math.log2(i + 2) for i, g in enumerate(gains))
        idcg = sum(g / math.log2(i + 2) for i, g in enumerate(ideal))
        ranking.append(
            {
                "origin": origin,
                "industry": industry,
                "precision_at_k": p,
                "recall_at_k": selected_positive / actual_positive if actual_positive else 0,
                "lift_at_k": p / base if base else None,
                "ndcg_at_k": dcg / idcg if idcg else 0,
                "top_k_actual_log_growth": mean(s["target"] for s, _ in top),
            }
        )
        selected_sets[(origin, industry)] = {s["area"] for s, _ in top}
    stability = []
    for (origin, industry), areas in selected_sets.items():
        previous = selected_sets.get((period_name(period_index(origin) - 1), industry))
        if previous is not None:
            stability.append(len(areas & previous) / len(areas | previous))
    by_group = {}
    if regression:
        for key in ("industry", "region"):
            by_group[key] = {
                value: mean(abs(e) for s, e in zip(samples, errors) if s[key] == value)
                for value in sorted({s[key] for s in samples})
            }
    return {
        "n": len(samples),
        "mae_log_change": mean(abs(e) for e in errors) if regression else None,
        "rmse_log_change": math.sqrt(mean(e * e for e in errors)) if regression else None,
        "wape_log_change": sum(abs(e) for e in errors)
        / max(1e-12, sum(abs(s["target"]) for s in samples))
        if regression
        else None,
        "precision": precision if regression else None,
        "recall": recall if regression else None,
        "f1": 2 * precision * recall / (precision + recall)
        if regression and precision + recall
        else None,
        "pr_auc_average_precision": average_precision,
        "confusion_matrix": [[tn, fp], [fn, tp]] if regression else None,
        "calibration": "not_validated_no_probability",
        "by_group_mae": by_group,
        "ranking": ranking,
        "mean_precision_at_k": mean(r["precision_at_k"] for r in ranking),
        "mean_ndcg_at_k": mean(r["ndcg_at_k"] for r in ranking),
        "mean_recall_at_k": mean(r["recall_at_k"] for r in ranking),
        "mean_lift_at_k": mean(r["lift_at_k"] for r in ranking if r["lift_at_k"] is not None)
        if any(r["lift_at_k"] is not None for r in ranking)
        else None,
        "rank_stability_jaccard": mean(stability) if stability else None,
        "horizon": 1,
    }


def train_and_evaluate(panel: Panel) -> dict:
    samples = supervised_samples(panel)
    origins = sorted({s["origin"] for s in samples})
    if len(origins) < 6:
        raise ValueError("최소 여섯 예측 시점과 공개일을 갖춘 데이터가 필요합니다.")
    holdout_count = max(1, len(origins)//4)
    test_origins = origins[-holdout_count:]
    first_test_cutoff = period_end(test_origins[0]).isoformat()
    validation_origins = [o for o in origins if period_index(o) < period_index(test_origins[0])-1][-holdout_count:]
    if not validation_origins:
        raise ValueError("공개 지연을 반영한 검증 분할 불가")
    validation = [s for s in samples if s["origin"] in validation_origins and s["target_published_at"] <= first_test_cutoff]
    first_validation_cutoff = period_end(validation_origins[0]).isoformat()
    train = [s for s in samples if s["origin"] < validation_origins[0] and s["target_published_at"] <= first_validation_cutoff]
    test = [s for s in samples if s["origin"] in test_origins]
    if min(len(train), len(validation), len(test)) < 30:
        raise ValueError(
            "시간 분할을 지원할 데이터가 부족합니다. 합성 데모로 경로를 먼저 검증하세요."
        )
    ridge = fit_ridge(train)
    methods = (*BASELINES, "ridge")
    validation_results = {m: evaluate(validation, m, ridge) for m in methods}
    # Predeclared selection: equal weight of relative MAE and (1-NDCG); only validation used.
    forecast_methods = ("last_change", "yearly", "trend", "ridge")
    reference = validation_results["last_change"]["mae_log_change"] or 1
    objective = {
        m: 0.5 * validation_results[m]["mae_log_change"] / reference
        + 0.5 * (1 - validation_results[m]["mean_ndcg_at_k"])
        for m in forecast_methods
    }
    selected = min(objective, key=lambda m: (objective[m], m))
    available = max(s["target_published_at"] for s in validation)
    artifact = {
        "contract": MODEL_CONTRACT,
        "feature_version": FEATURE_VERSION,
        "data_version": panel.data_version,
        "mode": "synthetic_demo"
        if panel.is_demo_data
        else ("real_model" if selected == "ridge" else "validated_baseline"),
        "selected_method": selected,
        "ridge": ridge,
        "available_at": available,
        "threshold_log_change": THRESHOLD,
        "threshold_business_growth": 0.02,
        "target": "log1p_sales_origin_plus_one_minus_origin",
        "supported_horizons": [1],
        "train_origin_max": max(s["origin"] for s in train),
        "validation_origin_min": min(s["origin"] for s in validation),
        "validation_origin_max": max(s["origin"] for s in validation),
        "test_origin_min": min(s["origin"] for s in test),
        "test_origin_max": max(s["origin"] for s in test),
        "split_counts": {"train": len(train), "validation": len(validation), "test": len(test)},
        "validation": validation_results,
        "selection_objective": objective,
        "test": {m: evaluate(test, m, ridge) for m in methods},
        "quality_claim": "synthetic_pipeline_only" if panel.is_demo_data else "local_holdout_only",
        "calibration": None,
        "prediction_interval": None,
    }
    artifact["model_version"] = MODEL_CONTRACT + "-" + content_version(artifact)
    return artifact


def save_model(artifact: dict, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(artifact, ensure_ascii=False, indent=2), encoding="utf-8")


def load_model(path: Path, panel: Panel) -> dict:
    artifact = json.loads(path.read_text(encoding="utf-8-sig"))
    if (
        artifact["contract"] != MODEL_CONTRACT
        or artifact["feature_version"] != FEATURE_VERSION
        or artifact["data_version"] != panel.data_version
    ):
        raise ValueError("모델·특징·데이터 버전 불일치")
    payload = {k: v for k, v in artifact.items() if k != "model_version"}
    if artifact["model_version"] != MODEL_CONTRACT + "-" + content_version(payload):
        raise ValueError("모델 무결성 불일치")
    return artifact


def run_growth_forecast(features: dict, artifact: dict) -> float:
    if artifact["selected_method"] == "ridge":
        value = predict_ridge(features, artifact["ridge"])
    else:
        value = run_growth_baseline(features, artifact["selected_method"])
    if not math.isfinite(value) or abs(value) > 2:
        raise ValueError("모델 출력이 안전한 범위를 벗어나 순위를 보류합니다.")
    return value

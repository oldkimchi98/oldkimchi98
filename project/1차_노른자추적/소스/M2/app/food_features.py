# Reused from food-trend-radar features.py; same window coverage and growth formula.

import math
from datetime import date, timedelta
from statistics import fmean
from typing import Any


def _safe_float(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _mean(values: list[float]) -> float | None:
    return round(fmean(values), 6) if values else None


def _round(value: float | None) -> float | None:
    return round(value, 6) if value is not None and math.isfinite(value) else None


def compute_series_features(
    points: list[tuple[str, float]],
    windows: list[int],
    minimum_window_coverage: float,
) -> dict[str, Any]:
    by_date: dict[date, float] = {}
    for period, value in points:
        try:
            parsed_date = date.fromisoformat(period[:10])
        except (TypeError, ValueError):
            continue
        numeric = _safe_float(value)
        if numeric is not None:
            by_date[parsed_date] = numeric

    if not by_date:
        return {"sample_count": 0}

    ordered_dates = sorted(by_date)
    latest_date = ordered_dates[-1]
    output: dict[str, Any] = {
        "sample_count": len(by_date),
        "first_period": ordered_dates[0].isoformat(),
        "last_period": latest_date.isoformat(),
        "latest_value": _round(by_date[latest_date]),
    }

    for window in windows:
        recent_start = latest_date - timedelta(days=window - 1)
        prior_end = recent_start - timedelta(days=1)
        prior_start = prior_end - timedelta(days=window - 1)
        recent = [value for day, value in by_date.items() if recent_start <= day <= latest_date]
        prior = [value for day, value in by_date.items() if prior_start <= day <= prior_end]
        required = max(1, math.ceil(window * minimum_window_coverage))
        recent_mean = _mean(recent) if len(recent) >= required else None
        prior_mean = _mean(prior) if len(prior) >= required else None
        growth = None
        if recent_mean is not None and prior_mean is not None and abs(prior_mean) > 1e-12:
            growth = _round((recent_mean - prior_mean) / abs(prior_mean))

        output[f"mean_{window}d"] = recent_mean
        output[f"previous_mean_{window}d"] = prior_mean
        output[f"growth_{window}d"] = growth
        output[f"coverage_{window}d"] = _round(len(recent) / window)
        output[f"persistence_{window}d"] = _round(sum(1 for value in recent if value > 0) / window)
        output[f"growth_evidence_sufficient_{window}d"] = (
            len(recent) >= required and len(prior) >= required
        )
    return output

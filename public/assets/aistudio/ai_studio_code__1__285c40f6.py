from dataclasses import dataclass

BASE_WEIGHTS: dict[str, float] = {
    "image": 0.35,
    "text": 0.30,
    "category": 0.15,
    "location": 0.10,
    "time": 0.10,
}


@dataclass(frozen=True)
class MatchScoreResult:
    total_score: float
    available_signals: list[str]
    applied_weights: dict[str, float]
    component_scores: dict[str, float | None]


def compute_missing_aware_score(
    image_score: float | None,
    text_score: float | None,
    category_score: float | None,
    location_score: float | None,
    time_score: float | None,
) -> MatchScoreResult:
    """
    Computes a 0-100 explainable similarity score, dynamically renormalizing
    weights across available signals so missing images never act as 0 or 100.
    """
    raw_scores: dict[str, float | None] = {
        "image": image_score,
        "text": text_score,
        "category": category_score,
        "location": location_score,
        "time": time_score,
    }

    available_signals = [k for k, v in raw_scores.items() if v is not None]
    if not available_signals:
        raise ValueError("At least one matching signal must be present.")

    active_weight_sum = sum(BASE_WEIGHTS[sig] for sig in available_signals)
    applied_weights = {
        sig: round(BASE_WEIGHTS[sig] / active_weight_sum, 4)
        for sig in available_signals
    }

    total = sum(
        applied_weights[sig] * float(raw_scores[sig])  # type: ignore[arg-type]
        for sig in available_signals
    )

    return MatchScoreResult(
        total_score=round(total, 2),
        available_signals=available_signals,
        applied_weights=applied_weights,
        component_scores=raw_scores,
    )
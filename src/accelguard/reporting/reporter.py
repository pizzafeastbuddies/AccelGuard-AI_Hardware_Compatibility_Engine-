"""Structured report serialization boundary."""

from accelguard.models.result import AnalysisResult


def to_json(result: AnalysisResult) -> str:
    """Serialize a completed analysis result as JSON (not implemented yet)."""
    raise NotImplementedError("Report serialization is planned.")

"""Structured report serialization for library and CLI transport callers."""

import json

from accelguard.models.result import AnalysisResult


def to_json(result: AnalysisResult) -> str:
    """Serialize an analysis result using its Pydantic JSON representation."""
    return result.model_dump_json()


def to_transport_json(result: AnalysisResult) -> str:
    """Serialize the versioned envelope consumed by the Express Python adapter."""
    return json.dumps(
        {
            "schema_version": "1.0",
            "status": "ok",
            "mode": "real",
            "result": json.loads(to_json(result)),
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )

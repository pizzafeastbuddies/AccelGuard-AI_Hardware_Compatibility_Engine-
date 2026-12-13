"""Structured report serialization.

Successful analyses use the versioned envelope::

    {
      "schema_version": "1.0",
      "status": "ok",
      "result": {
        "verdict": "needs_validation",
        "risk": "medium",
        "findings": [],
        "recommendations": []
      }
    }

Requests that cannot be analysed (for example a manifest that failed to
parse) use ``"status": "error"`` with an ``errors`` list instead of
``result``.
"""

import json
from collections.abc import Iterable
from typing import Any

from accelguard.models import AnalysisResult, ParseResult

REPORT_SCHEMA_VERSION = "1.0"
STATUS_OK = "ok"
STATUS_ERROR = "error"


def build_report(result: AnalysisResult) -> dict[str, Any]:
    """Return the JSON-ready report envelope for one analysis result."""
    return {
        "schema_version": REPORT_SCHEMA_VERSION,
        "status": STATUS_OK,
        "result": {
            "verdict": result.verdict.value,
            "risk": result.risk_level.value if result.risk_level is not None else None,
            "findings": [finding.model_dump(mode="json") for finding in result.findings],
            "recommendations": list(result.recommendations),
        },
    }


def build_error_report(
    errors: Iterable[str],
    *,
    parse_result: ParseResult | None = None,
) -> dict[str, Any]:
    """Return the error envelope; parse errors and unsupported entries are included."""
    messages = list(errors)
    report: dict[str, Any] = {
        "schema_version": REPORT_SCHEMA_VERSION,
        "status": STATUS_ERROR,
        "errors": messages,
    }
    if parse_result is not None:
        messages.extend(e for e in parse_result.errors if e not in messages)
        if parse_result.unsupported_entries:
            report["unsupported_entries"] = [
                entry.model_dump(mode="json")
                for entry in parse_result.unsupported_entries
            ]
    return report


def _dumps(report: dict[str, Any], indent: int | None) -> str:
    return json.dumps(report, indent=indent, ensure_ascii=False)


def to_json(result: AnalysisResult, *, indent: int | None = 2) -> str:
    """Serialize a completed analysis result as a JSON report."""
    return _dumps(build_report(result), indent)


def to_transport_json(result: AnalysisResult) -> str:
    """Serialize the versioned result envelope consumed by the Express adapter."""
    return json.dumps(
        {
            "schema_version": REPORT_SCHEMA_VERSION,
            "status": STATUS_OK,
            "mode": "real",
            "result": json.loads(result.model_dump_json()),
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )


def error_to_json(
    errors: Iterable[str],
    *,
    parse_result: ParseResult | None = None,
    indent: int | None = 2,
) -> str:
    """Serialize an error report as JSON."""
    return _dumps(build_error_report(errors, parse_result=parse_result), indent)

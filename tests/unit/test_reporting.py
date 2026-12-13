"""Shape of the schema 1.0 JSON success and error reports."""

import json

from accelguard.models import (
    AnalysisResult,
    ConfidenceLevel,
    EvidenceItem,
    EvidenceType,
    Finding,
    FindingSeverity,
    RiskLevel,
    Verdict,
)
from accelguard.parsers import parse_manifest_text
from accelguard.reporting import (
    REPORT_SCHEMA_VERSION,
    build_error_report,
    build_report,
    error_to_json,
    to_json,
    to_transport_json,
)

EXPECTED_EXAMPLE_REPORT = {
    "schema_version": "1.0",
    "status": "ok",
    "result": {
        "verdict": "needs_validation",
        "risk": "medium",
        "findings": [],
        "recommendations": [],
    },
}


def make_result(**overrides) -> AnalysisResult:
    values = {
        "analysis_id": "analysis-001",
        "target_id": "gpu-001",
        "verdict": Verdict.NEEDS_VALIDATION,
        "risk_level": RiskLevel.MEDIUM,
    }
    values.update(overrides)
    return AnalysisResult(**values)


def test_example_result_matches_the_agreed_output() -> None:
    result = make_result()

    assert REPORT_SCHEMA_VERSION == "1.0"
    assert build_report(result) == EXPECTED_EXAMPLE_REPORT
    assert json.loads(to_json(result)) == EXPECTED_EXAMPLE_REPORT


def test_internal_fields_are_not_part_of_the_envelope() -> None:
    report = build_report(make_result(analysis_metadata={"engine_version": "0.1.0"}))

    assert set(report) == {"schema_version", "status", "result"}
    assert set(report["result"]) == {"verdict", "risk", "findings", "recommendations"}


def test_findings_and_recommendations_are_serialized() -> None:
    finding = Finding(
        finding_id="finding-1",
        rule_id="backend-mismatch",
        category="backend",
        severity=FindingSeverity.HIGH,
        evidence_type=EvidenceType.MANIFEST,
        message="torch is pinned to a ROCm build but the target uses CUDA.",
        evidence=[
            EvidenceItem(
                evidence_type=EvidenceType.MANIFEST,
                source="requirements.txt",
                description="Pinned local version",
                observed_value="torch==2.5.0+rocm6.2",
            )
        ],
        confidence=ConfidenceLevel.HIGH,
        affected_dependencies=["torch"],
    )
    result = make_result(
        verdict=Verdict.INCOMPATIBLE,
        risk_level=RiskLevel.HIGH,
        findings=[finding],
        recommendations=["Install the CUDA build of torch."],
    )

    report = json.loads(to_json(result))

    assert report["result"]["verdict"] == "incompatible"
    assert report["result"]["risk"] == "high"
    assert report["result"]["recommendations"] == ["Install the CUDA build of torch."]
    [serialized] = report["result"]["findings"]
    assert serialized["severity"] == "high"
    assert serialized["confidence"] == "high"
    assert serialized["evidence"][0]["observed_value"] == "torch==2.5.0+rocm6.2"
    assert Finding.model_validate(serialized) == finding


def test_indent_controls_formatting() -> None:
    result = make_result()

    assert "\n" in to_json(result)
    assert "\n" not in to_json(result, indent=None)


def test_transport_report_preserves_the_express_response_contract() -> None:
    report = json.loads(to_transport_json(make_result()))

    assert report["schema_version"] == "1.0"
    assert report["status"] == "ok"
    assert report["mode"] == "real"
    assert report["result"]["analysis_id"] == "analysis-001"
    assert report["result"]["risk_level"] == "medium"


def test_report_keeps_unassessed_risk_null() -> None:
    result = make_result(
        risk_level=None,
        analysis_metadata={"risk_assessment": "not_performed"},
    )

    assert build_report(result)["result"]["risk"] is None


def test_error_report_without_parse_result() -> None:
    report = build_error_report(["Something went wrong."])

    assert report == {
        "schema_version": "1.0",
        "status": "error",
        "errors": ["Something went wrong."],
    }


def test_error_report_includes_parse_errors_and_unsupported_entries() -> None:
    failed = parse_manifest_text("???", "requirements.txt", project_name="Broken")

    report = json.loads(
        error_to_json(["Manifest could not be parsed."], parse_result=failed)
    )

    assert report["status"] == "error"
    assert report["errors"][0] == "Manifest could not be parsed."
    [entry] = report["unsupported_entries"]
    assert entry["raw_manifest_entry"] == "???"
    assert entry["line_number"] == 1
    assert entry["reason"].startswith("Invalid requirement")


def test_error_report_does_not_duplicate_messages() -> None:
    failed = parse_manifest_text("dependencies: [", "environment.yml", project_name="Bad")
    [parse_error] = failed.errors

    report = build_error_report([parse_error], parse_result=failed)

    assert report["errors"] == [parse_error]
    assert "unsupported_entries" not in report

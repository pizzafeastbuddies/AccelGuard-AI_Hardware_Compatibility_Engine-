"""Validation and serialization checks for the public model contracts."""

import pytest
from pydantic import ValidationError

from accelguard import (
    AnalysisResult,
    Dependency,
    Finding,
    HardwareProfile,
    ParseResult,
    ProjectProfile,
)
from accelguard.api import analyze_project
from accelguard.models import (
    CompletenessStatus,
    ConfidenceLevel,
    DependencySourceType,
    EvidenceItem,
    EvidenceType,
    FindingSeverity,
    HardwareCompleteness,
    OperatingSystem,
    PackageManager,
    ParseStatus,
    RiskLevel,
    UnsupportedManifestEntry,
    ValidationStatus,
    Verdict,
)


def make_dependency() -> Dependency:
    return Dependency(
        normalized_name="numpy",
        original_name="NumPy",
        package_manager=PackageManager.PIP,
        version_specifier=">=1.26",
        source_file="requirements.txt",
        raw_manifest_entry="NumPy>=1.26",
        source_type=DependencySourceType.REGISTRY,
        environment_marker='python_version >= "3.11"',
        extras=["test"],
    )


def make_project(
    parser_status: ParseStatus = ParseStatus.PARTIAL,
) -> ProjectProfile:
    return ProjectProfile(
        project_id="project-1",
        project_name="Example",
        source_manifests=["requirements.txt"],
        dependencies=[make_dependency()],
        python_requirement=">=3.11",
        parser_status=parser_status,
        warnings=["Some manifest entries were not understood."],
    )


def test_dependency_preserves_normalized_and_original_manifest_values() -> None:
    dependency = make_dependency()

    assert dependency.normalized_name == "numpy"
    assert dependency.original_name == "NumPy"
    assert dependency.raw_manifest_entry == "NumPy>=1.26"
    assert dependency.package_manager is PackageManager.PIP
    assert dependency.source_type is DependencySourceType.REGISTRY
    assert dependency.source_file == "requirements.txt"
    assert dependency.extras == ["test"]


def test_controlled_values_are_validated() -> None:
    with pytest.raises(ValidationError):
        Dependency(
            normalized_name="numpy",
            original_name="NumPy",
            package_manager="maven",
            source_file="requirements.txt",
            raw_manifest_entry="NumPy",
            source_type="registry",
        )

    with pytest.raises(ValidationError):
        ParseResult(status="unknown")

    with pytest.raises(ValidationError):
        AnalysisResult(
            analysis_id="analysis-1",
            target_id="target-1",
            verdict="likely_compatible",
            risk_level="low",
        )


def test_required_fields_and_optional_profile_facts() -> None:
    with pytest.raises(ValidationError):
        ProjectProfile(project_name="Missing project ID")

    with pytest.raises(ValidationError):
        Dependency(
            normalized_name="numpy",
            original_name="NumPy",
            package_manager=PackageManager.PIP,
            source_file="requirements.txt",
            source_type=DependencySourceType.REGISTRY,
        )

    profile = HardwareProfile(target_id="target-1", name="Unknown environment")
    assert profile.driver_version is None
    assert profile.runtime_version is None


@pytest.mark.parametrize(
    ("status", "parsed_count", "unsupported_count", "has_profile"),
    [
        (ParseStatus.SUCCESS, 1, 0, True),
        (ParseStatus.PARTIAL, 1, 2, True),
        (ParseStatus.FAILED, 0, 0, False),
    ],
)
def test_parse_result_represents_each_parse_status(
    status: ParseStatus,
    parsed_count: int,
    unsupported_count: int,
    has_profile: bool,
) -> None:
    unsupported_entries = [
        UnsupportedManifestEntry(
            source_file="requirements.txt",
            raw_manifest_entry=f"unsupported-{index}",
            reason="Unsupported manifest syntax.",
            line_number=index + 1,
        )
        for index in range(unsupported_count)
    ]
    result = ParseResult(
        status=status,
        project_profile=make_project(status) if has_profile else None,
        parsed_count=parsed_count,
        unsupported_count=unsupported_count,
        unsupported_entries=unsupported_entries,
        errors=["Could not read one manifest entry."]
        if status is ParseStatus.FAILED
        else [],
    )

    assert result.status is status
    assert (result.project_profile is not None) is has_profile
    assert result.parsed_count == parsed_count
    assert result.unsupported_count == unsupported_count
    assert len(result.unsupported_entries) == unsupported_count
    if unsupported_entries:
        assert result.unsupported_entries[0].raw_manifest_entry == "unsupported-0"


def test_parse_success_cannot_hide_unsupported_entries() -> None:
    with pytest.raises(ValidationError):
        ParseResult(
            status=ParseStatus.SUCCESS,
            unsupported_count=1,
            unsupported_entries=[
                UnsupportedManifestEntry(
                    source_file="requirements.txt",
                    raw_manifest_entry="unsupported",
                    reason="Unsupported syntax.",
                )
            ],
        )


def test_unknown_hardware_facts_remain_unset() -> None:
    profile = HardwareProfile(target_id="target-1", name="Unspecified target")

    assert profile.operating_system is None
    assert profile.os_version is None
    assert profile.vendor is None
    assert profile.device_name is None
    assert profile.compute_backend is None
    assert profile.driver_version is None
    assert profile.runtime_version is None
    assert profile.python_version is None
    assert profile.framework_versions == {}
    assert profile.provenance == {}
    assert profile.completeness.status is CompletenessStatus.UNKNOWN


def test_hardware_provenance_completeness_and_validation_are_separate() -> None:
    profile = HardwareProfile(
        target_id="target-1",
        name="Configured target",
        operating_system=OperatingSystem.LINUX,
        vendor="NVIDIA",
        driver_version="550.54",
        provenance={
            "driver_version": {
                "source": "user_input",
                "note": "Provided in target configuration.",
            }
        },
        completeness=HardwareCompleteness(
            status=CompletenessStatus.PARTIAL,
            known_fields=["operating_system", "vendor", "driver_version"],
            missing_fields=["runtime_version"],
        ),
    )

    assert profile.provenance["driver_version"].source == "user_input"
    assert profile.completeness.status is CompletenessStatus.PARTIAL
    assert profile.completeness.missing_fields == ["runtime_version"]


def test_finding_uses_structured_evidence_and_safe_confidence_default() -> None:
    finding = Finding(
        finding_id="finding-1",
        rule_id="runtime-version",
        category="runtime",
        severity=FindingSeverity.MEDIUM,
        evidence_type=EvidenceType.MANIFEST,
        message="A runtime requirement was declared.",
        evidence=[
            EvidenceItem(
                evidence_type=EvidenceType.MANIFEST,
                source="environment.yml",
                description="Manifest entry",
                observed_value="numpy>=1.26",
            )
        ],
        affected_dependencies=["numpy"],
    )

    assert finding.confidence is ConfidenceLevel.UNKNOWN
    assert finding.evidence[0].source == "environment.yml"
    assert finding.recommendation is None


def test_analysis_result_keeps_verdict_independent_from_risk() -> None:
    result = AnalysisResult(
        analysis_id="analysis-1",
        target_id="target-1",
        verdict=Verdict.INCOMPATIBLE,
        risk_level=RiskLevel.LOW,
        findings=[],
        recommendations=["Review the declared environment."],
        analysis_metadata={"engine_version": "0.1.0"},
        validation_status=ValidationStatus.NOT_RUN,
    )

    assert result.verdict is Verdict.INCOMPATIBLE
    assert result.risk_level is RiskLevel.LOW
    assert result.validation_status is ValidationStatus.NOT_RUN
    assert result.target_id == "target-1"
    assert not hasattr(result, "compatibility_percentage")


def test_assessed_medium_risk_remains_medium() -> None:
    result = AnalysisResult(
        analysis_id="analysis-medium",
        target_id="target-medium",
        verdict=Verdict.NEEDS_VALIDATION,
        risk_level=RiskLevel.MEDIUM,
        analysis_metadata={"risk_assessment": "performed"},
    )

    assert result.risk_level is RiskLevel.MEDIUM
    assert result.analysis_metadata["risk_assessment"] == "performed"


def test_unassessed_risk_requires_null_level_and_not_performed_metadata() -> None:
    with pytest.raises(ValidationError, match="risk_assessment='not_performed'"):
        AnalysisResult(
            analysis_id="analysis-null-without-status",
            target_id="target-1",
            verdict=Verdict.INSUFFICIENT_INFORMATION,
            risk_level=None,
        )

    with pytest.raises(ValidationError, match="risk_level must be null"):
        AnalysisResult(
            analysis_id="analysis-placeholder",
            target_id="target-1",
            verdict=Verdict.INSUFFICIENT_INFORMATION,
            risk_level=RiskLevel.MEDIUM,
            analysis_metadata={"risk_assessment": "not_performed"},
        )


def test_public_analysis_api_preserves_uncertainty_without_rules() -> None:
    results = analyze_project(
        make_project(),
        [HardwareProfile(target_id="target-1", name="Target")],
    )

    assert len(results) == 1
    assert results[0].verdict is Verdict.INSUFFICIENT_INFORMATION
    assert results[0].findings == []


def test_nested_models_serialize_and_deserialize() -> None:
    project = make_project()
    parse_result = ParseResult(
        status=ParseStatus.PARTIAL,
        project_profile=project,
        parsed_count=1,
        unsupported_count=1,
        unsupported_entries=[
            UnsupportedManifestEntry(
                source_file="requirements.txt",
                raw_manifest_entry="unsupported == syntax",
                reason="Unsupported version constraint.",
            )
        ],
    )
    profile = HardwareProfile(
        target_id="target-1",
        name="Linux host",
        operating_system=OperatingSystem.LINUX,
        completeness=HardwareCompleteness(
            status=CompletenessStatus.PARTIAL,
            known_fields=["operating_system"],
        ),
    )
    result = AnalysisResult(
        analysis_id="analysis-1",
        target_id=profile.target_id,
        verdict=Verdict.NEEDS_VALIDATION,
        risk_level=RiskLevel.MEDIUM,
        findings=[
            Finding(
                finding_id="finding-1",
                rule_id="target-data",
                category="hardware",
                severity=FindingSeverity.UNKNOWN,
                message="The target profile is incomplete.",
            )
        ],
    )

    serialized = result.model_dump_json()
    restored = AnalysisResult.model_validate_json(serialized)

    assert restored == result
    assert restored.findings[0].confidence is ConfidenceLevel.UNKNOWN
    assert ProjectProfile.model_validate_json(project.model_dump_json()) == project
    assert HardwareProfile.model_validate_json(profile.model_dump_json()) == profile
    assert ParseResult.model_validate_json(parse_result.model_dump_json()) == parse_result

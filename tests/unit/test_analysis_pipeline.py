"""Conservative analysis tests while curated compatibility rules are absent."""

from accelguard.api import analyze_project
from accelguard.models import HardwareProfile
from accelguard.models.enums import ParseStatus, ValidationStatus, Verdict
from accelguard.parsers.requirements import parse_requirements_text


def test_analysis_preserves_unknown_compatibility_and_risk_state() -> None:
    parsed = parse_requirements_text(
        "torch==2.5.0\n",
        project_id="project-1",
        project_name="PyTorch project",
    )
    assert parsed.project_profile is not None

    result = analyze_project(
        parsed.project_profile,
        [
            HardwareProfile(
                target_id="target-1",
                name="NVIDIA CUDA target",
                vendor="nvidia",
                compute_backend="CUDA",
                framework_versions={"pytorch": "2.5.0"},
            )
        ],
    )[0]

    assert result.verdict is Verdict.INSUFFICIENT_INFORMATION
    assert result.risk_level is None
    assert result.findings == []
    assert result.validation_status is ValidationStatus.NOT_RUN
    assert result.analysis_metadata["knowledge_records_available"] is False
    assert result.analysis_metadata["rules_evaluated"] is False
    assert result.analysis_metadata["risk_assessment"] == "not_performed"


def test_known_or_unknown_torch_versions_are_not_guessed_without_knowledge() -> None:
    for requirement in ("torch==2.5.0", "torch==0.0.1"):
        parsed = parse_requirements_text(
            requirement,
            project_id="project-2",
            project_name="Unknown compatibility",
        )
        assert parsed.project_profile is not None
        result = analyze_project(
            parsed.project_profile,
            [HardwareProfile(target_id="target-2", name="Incomplete target")],
        )[0]
        assert result.verdict is Verdict.INSUFFICIENT_INFORMATION
        assert result.analysis_metadata["parser_status"] == ParseStatus.SUCCESS.value


def test_unsupported_dependencies_are_preserved_but_do_not_create_findings() -> None:
    parsed = parse_requirements_text(
        "-r nested-requirements.txt\n",
        project_id="project-3",
        project_name="Unsupported declaration",
    )
    assert parsed.project_profile is not None

    result = analyze_project(
        parsed.project_profile,
        [HardwareProfile(target_id="target-3", name="Target")],
    )[0]

    assert parsed.status is ParseStatus.FAILED
    assert parsed.unsupported_count == 1
    assert result.verdict is Verdict.INSUFFICIENT_INFORMATION
    assert result.findings == []

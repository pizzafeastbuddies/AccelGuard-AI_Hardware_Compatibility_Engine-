"""Static analysis orchestration with an explicit unsupported-knowledge result."""

from uuid import uuid4

from accelguard.models import AnalysisResult, HardwareProfile, ProjectProfile
from accelguard.models.enums import ValidationStatus, Verdict


def analyze(
    project: ProjectProfile,
    targets: list[HardwareProfile],
) -> list[AnalysisResult]:
    """Preserve uncertainty until curated compatibility records and rules exist."""
    results: list[AnalysisResult] = []
    for target in targets:
        supplied_hardware_fields = sum(
            value is not None
            for value in (
                target.operating_system,
                target.os_version,
                target.architecture,
                target.vendor,
                target.device_type,
                target.device_name,
                target.compute_backend,
                target.driver_version,
                target.runtime_version,
                target.python_version,
            )
        ) + len(target.framework_versions)
        results.append(
            AnalysisResult(
                analysis_id=str(uuid4()),
                target_id=target.target_id,
                verdict=Verdict.INSUFFICIENT_INFORMATION,
                risk_level=None,
                findings=[],
                recommendations=[
                    "No curated compatibility knowledge or Python rule evaluator is available; no compatibility conclusion was produced.",
                    "Risk assessment was not performed; no risk level is available.",
                    "Review the supplied manifest and hardware facts when the Python compatibility knowledge layer is available.",
                    *project.warnings,
                ],
                analysis_metadata={
                    "compatibility_evaluation": "unavailable",
                    "knowledge_records_available": False,
                    "rules_evaluated": False,
                    "risk_assessment": "not_performed",
                    "dependency_count": len(project.dependencies),
                    "unsupported_entry_count": len(project.warnings),
                    "hardware_facts_provided": supplied_hardware_fields,
                    "parser_status": (
                        project.parser_status.value if project.parser_status else "unknown"
                    ),
                },
                validation_status=ValidationStatus.NOT_RUN,
            )
        )
    return results

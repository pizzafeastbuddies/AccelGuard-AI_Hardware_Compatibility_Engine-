"""Public Python library interface for future static analysis."""

from accelguard.models import AnalysisResult, HardwareProfile, ProjectProfile


def analyze_project(
    project: ProjectProfile,
    targets: list[HardwareProfile],
) -> list[AnalysisResult]:
    """Return one analysis result per target (not implemented yet)."""
    raise NotImplementedError("Python analysis is planned but not implemented.")

"""Public Python library interface for future static analysis."""

from accelguard.models.hardware import HardwareTarget
from accelguard.models.project import Project
from accelguard.models.result import AnalysisResult


def analyze_project(
    project: Project,
    targets: list[HardwareTarget],
) -> AnalysisResult:
    """Analyze declared project inputs against targets (not implemented yet)."""
    raise NotImplementedError("Python analysis is planned but not implemented.")

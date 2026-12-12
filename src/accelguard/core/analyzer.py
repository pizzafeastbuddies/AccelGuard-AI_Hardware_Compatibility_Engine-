"""Static analysis orchestration boundary."""

from accelguard.models.hardware import HardwareTarget
from accelguard.models.project import Project
from accelguard.models.result import AnalysisResult


def analyze(
    project: Project,
    targets: list[HardwareTarget],
) -> AnalysisResult:
    """Coordinate analysis stages (not implemented yet)."""
    raise NotImplementedError("The analysis pipeline is planned.")

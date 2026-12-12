"""Static analysis orchestration boundary."""

from accelguard.models import AnalysisResult, HardwareProfile, ProjectProfile


def analyze(
    project: ProjectProfile,
    targets: list[HardwareProfile],
) -> list[AnalysisResult]:
    """Coordinate analysis stages (not implemented yet)."""
    raise NotImplementedError("The analysis pipeline is planned.")

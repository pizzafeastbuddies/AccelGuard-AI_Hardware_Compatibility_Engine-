"""Deterministic compatibility rule evaluation boundary."""

from accelguard.models.finding import Finding
from accelguard.models.hardware import HardwareTarget
from accelguard.models.project import Project


def evaluate_rules(
    project: Project,
    target: HardwareTarget,
) -> list[Finding]:
    """Evaluate built-in compatibility rules (not implemented yet)."""
    raise NotImplementedError("Compatibility rules are planned.")

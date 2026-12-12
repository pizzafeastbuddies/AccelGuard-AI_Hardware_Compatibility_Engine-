"""Deterministic compatibility rule evaluation boundary."""

from accelguard.models import Finding, HardwareProfile, ProjectProfile


def evaluate_rules(
    project: ProjectProfile,
    target: HardwareProfile,
) -> list[Finding]:
    """Evaluate built-in compatibility rules (not implemented yet)."""
    raise NotImplementedError("Compatibility rules are planned.")

"""Risk interpretation boundary; scoring is deferred."""

from accelguard.models.finding import Finding


def assess_risk(findings: list[Finding]) -> float:
    """Derive a future risk indicator from findings (not implemented yet)."""
    raise NotImplementedError("Risk scoring is planned.")

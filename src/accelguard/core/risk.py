"""Risk interpretation boundary; scoring is deferred."""

from accelguard.models import Finding, RiskLevel


def assess_risk(findings: list[Finding]) -> RiskLevel:
    """Derive a future categorical risk level (not implemented yet)."""
    raise NotImplementedError("Risk scoring is planned.")

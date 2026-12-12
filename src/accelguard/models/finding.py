"""Evidence-bearing compatibility finding data contract."""

from pydantic import BaseModel, ConfigDict, Field

from accelguard.models.enums import ConfidenceLevel, EvidenceType, FindingSeverity
from accelguard.models.evidence import EvidenceItem


class Finding(BaseModel):
    """A rule finding with structured evidence and an explicit confidence."""

    model_config = ConfigDict(frozen=True)

    finding_id: str = Field(min_length=1)
    rule_id: str = Field(min_length=1)
    category: str = Field(min_length=1)
    severity: FindingSeverity
    evidence_type: EvidenceType = EvidenceType.UNKNOWN
    message: str = Field(min_length=1)
    evidence: list[EvidenceItem] = Field(default_factory=list)
    recommendation: str | None = None
    confidence: ConfidenceLevel = ConfidenceLevel.UNKNOWN
    affected_dependencies: list[str] = Field(default_factory=list)

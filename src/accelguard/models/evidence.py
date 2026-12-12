"""Structured evidence attached to a compatibility finding."""

from pydantic import BaseModel, ConfigDict, Field

from accelguard.models.enums import EvidenceType

ScalarMetadata = str | int | float | bool | None


class EvidenceItem(BaseModel):
    """A fact and its source, retained without interpreting it as a verdict."""

    model_config = ConfigDict(frozen=True)

    evidence_type: EvidenceType
    source: str = Field(min_length=1)
    description: str = Field(min_length=1)
    observed_value: str | None = None
    metadata: dict[str, ScalarMetadata] = Field(default_factory=dict)

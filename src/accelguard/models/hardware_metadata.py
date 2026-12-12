"""Hardware profile provenance and completeness records."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from accelguard.models.enums import CompletenessStatus


class ProvenanceRecord(BaseModel):
    """Origin metadata for a known hardware profile field."""

    model_config = ConfigDict(frozen=True)

    source: str = Field(min_length=1)
    observed_at: datetime | None = None
    note: str | None = None


class HardwareCompleteness(BaseModel):
    """Coverage of available profile facts, separate from verification."""

    model_config = ConfigDict(frozen=True)

    status: CompletenessStatus = CompletenessStatus.UNKNOWN
    known_fields: list[str] = Field(default_factory=list)
    missing_fields: list[str] = Field(default_factory=list)

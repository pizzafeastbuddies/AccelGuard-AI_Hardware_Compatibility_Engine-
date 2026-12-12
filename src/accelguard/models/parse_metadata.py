"""Records for manifest input that could not yet be modeled as a dependency."""

from pydantic import BaseModel, ConfigDict, Field


class UnsupportedManifestEntry(BaseModel):
    """Raw manifest content retained for a deferred or unsupported syntax."""

    model_config = ConfigDict(frozen=True)

    source_file: str = Field(min_length=1)
    raw_manifest_entry: str = Field(min_length=1)
    reason: str = Field(min_length=1)
    line_number: int | None = Field(default=None, ge=1)

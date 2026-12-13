"""Loading and validating the bundled compatibility knowledge records."""

import json
from datetime import date
from importlib.resources import files
from typing import Literal
from urllib.parse import urlsplit

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)


class CompatibilityRecord(BaseModel):
    """A source-backed compatibility statement with explicit evidence limits."""

    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)

    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]*$")
    framework: str = Field(min_length=1)
    backend: str = Field(min_length=1)
    version_constraints: list[str] = Field(
        min_length=1,
        description="Free-text evidence notes, not executable compatibility rules.",
    )
    python_constraints: list[str] = Field(default_factory=list)
    wheel_tags: list[str] = Field(default_factory=list)
    validated_releases: list[str] = Field(default_factory=list)
    distribution_channels: list[str] = Field(default_factory=list)
    runtime_requirements: str | None
    driver_requirements: str | None
    hardware_constraints: list[str] = Field(min_length=1)
    architecture_support: list[str] = Field(default_factory=list)
    os_constraints: list[str] = Field(min_length=1)
    support_status: Literal["supported", "unsupported", "unknown"] = Field(
        description=(
            "Whether sources document the option; supported does not imply "
            "universal hardware or workload compatibility."
        )
    )
    evidence_status: Literal[
        "verified", "partially_verified", "unverified", "unknown"
    ]
    evidence_type: str = Field(min_length=1)
    source_urls: list[str] = Field(min_length=1)
    last_verified: date
    explanation: str = Field(min_length=1)
    limitations: list[str] = Field(min_length=1)
    source_scope: list[str] = Field(default_factory=list)
    general_compatibility_facts: list[str] = Field(default_factory=list)
    installation_methods: list[str] = Field(default_factory=list)
    wheel_runtime_dependencies: list[str] = Field(default_factory=list)
    linux_validated_components: list[str] = Field(default_factory=list)
    windows_host_driver_requirements: list[str] = Field(default_factory=list)
    wsl2_guest_runtime_requirements: list[str] = Field(default_factory=list)
    unknown_fields: list[Literal["runtime_requirements", "driver_requirements"]] = (
        Field(default_factory=list)
    )

    @field_validator("source_urls")
    @classmethod
    def require_https_sources(cls, source_urls: list[str]) -> list[str]:
        for source_url in source_urls:
            parsed_url = urlsplit(source_url)
            if parsed_url.scheme != "https" or not parsed_url.netloc:
                raise ValueError("source URLs must be absolute HTTPS URLs")
        return source_urls

    @model_validator(mode="after")
    def explain_unknown_requirements(self) -> "CompatibilityRecord":
        null_fields = {
            field_name
            for field_name in ("runtime_requirements", "driver_requirements")
            if getattr(self, field_name) is None
        }
        declared_unknown_fields = set(self.unknown_fields)
        if null_fields != declared_unknown_fields:
            unexplained_fields = null_fields.symmetric_difference(
                declared_unknown_fields
            )
            raise ValueError(
                "unknown_fields must exactly match null requirements: "
                + ", ".join(sorted(unexplained_fields))
            )
        return self


def validate_compatibility_records(data: object) -> tuple[CompatibilityRecord, ...]:
    """Validate a JSON-compatible record list and require unique identifiers."""
    if not isinstance(data, list) or not data:
        raise ValueError("compatibility knowledge must be a non-empty list")

    records = tuple(CompatibilityRecord.model_validate(item) for item in data)
    record_ids = [record.id for record in records]
    if len(record_ids) != len(set(record_ids)):
        raise ValueError("compatibility record IDs must be unique")
    return records


def load_pytorch_compatibility_knowledge() -> tuple[CompatibilityRecord, ...]:
    """Load and validate the bundled PyTorch compatibility records."""
    resource = files("accelguard.knowledge").joinpath("pytorch_compatibility.json")
    data = json.loads(resource.read_text(encoding="utf-8"))
    return validate_compatibility_records(data)

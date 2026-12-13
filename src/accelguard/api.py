"""Public Python library and transport request interface."""

import re
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from accelguard.core.analyzer import analyze
from accelguard.models import AnalysisResult, HardwareProfile, ProjectProfile
from accelguard.models.enums import OperatingSystem

ProjectId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
ProjectName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=140)]
TargetId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
TargetName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
VendorName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
SourceFile = Annotated[str, StringConstraints(min_length=1, max_length=1_000)]
MAX_MANIFEST_TEXT_CODE_POINTS = 100_000
SOURCE_FILE_WHITESPACE_ONLY = re.compile(
    r"[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]*"
)


class AnalysisProjectRequest(BaseModel):
    """Manifest content sent to the Python transport boundary."""

    model_config = ConfigDict(extra="ignore")

    project_id: ProjectId
    project_name: ProjectName
    manifest_type: Literal["requirements.txt", "pyproject.toml", "environment.yml"]
    source_file: SourceFile | None = None
    requirements_text: str = Field(
        min_length=1,
        max_length=MAX_MANIFEST_TEXT_CODE_POINTS,
        description="Limited by Unicode code points, matching JavaScript Array.from(string).length.",
    )

    @field_validator("source_file")
    @classmethod
    def reject_blank_source_file(cls, value: SourceFile | None) -> SourceFile | None:
        if value is not None and SOURCE_FILE_WHITESPACE_ONLY.fullmatch(value):
            raise ValueError("source_file cannot be whitespace-only")
        return value


class AnalysisHardwareRequest(BaseModel):
    """Hardware facts supplied by the frontend; absent facts stay unset."""

    model_config = ConfigDict(extra="ignore")

    target_id: TargetId
    name: TargetName
    vendor: VendorName
    compute_backend: str | None = None
    operating_system: OperatingSystem | None = None
    os_version: str | None = Field(default=None, max_length=120)
    architecture: str | None = Field(default=None, max_length=120)
    device_name: str | None = Field(default=None, max_length=240)
    driver_version: str | None = Field(default=None, max_length=120)
    python_version: str | None = Field(default=None, max_length=60)
    framework_versions: dict[str, str] = Field(default_factory=dict)
    preset_id: str | None = Field(default=None, max_length=120)


class AnalysisRequest(BaseModel):
    """Versioned request accepted by `accelguard analyze`."""

    model_config = ConfigDict(extra="ignore")

    schema_version: Literal["1.0"]
    project: AnalysisProjectRequest
    hardware: AnalysisHardwareRequest


def parse_analysis_request(payload: object) -> AnalysisRequest:
    """Validate a JSON-compatible transport payload against schema version 1.0."""
    return AnalysisRequest.model_validate(payload)


def analyze_project(
    project: ProjectProfile,
    targets: list[HardwareProfile],
) -> list[AnalysisResult]:
    """Return conservative per-target results from the implemented analysis pipeline."""
    return analyze(project, targets)

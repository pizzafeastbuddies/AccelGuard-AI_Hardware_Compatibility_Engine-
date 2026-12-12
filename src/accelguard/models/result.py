"""Top-level analysis result data contract."""

from pydantic import BaseModel, ConfigDict, Field

from accelguard.models.finding import Finding
from accelguard.models.hardware import HardwareTarget
from accelguard.models.project import Project


class AnalysisResult(BaseModel):
    """A project's findings for one or more requested targets."""

    model_config = ConfigDict(frozen=True)

    project: Project
    targets: list[HardwareTarget] = Field(default_factory=list)
    findings: list[Finding] = Field(default_factory=list)

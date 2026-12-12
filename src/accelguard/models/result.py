"""Parse and per-target analysis result data contracts."""

from pydantic import BaseModel, ConfigDict, Field, model_validator

from accelguard.models.enums import ParseStatus, RiskLevel, ValidationStatus, Verdict
from accelguard.models.finding import Finding
from accelguard.models.parse_metadata import UnsupportedManifestEntry
from accelguard.models.project import ProjectProfile


class ParseResult(BaseModel):
    """Outcome and accounting for a manifest-parsing attempt."""

    model_config = ConfigDict(frozen=True)

    status: ParseStatus
    project_profile: ProjectProfile | None = None
    warnings: list[str] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    parsed_count: int = Field(default=0, ge=0)
    unsupported_count: int = Field(default=0, ge=0)
    unsupported_entries: list[UnsupportedManifestEntry] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_parse_accounting(self) -> "ParseResult":
        if self.unsupported_count != len(self.unsupported_entries):
            raise ValueError(
                "unsupported_count must match the retained unsupported entries."
            )
        if self.status is ParseStatus.SUCCESS and self.unsupported_count:
            raise ValueError("A successful parse cannot contain unsupported entries.")
        if (
            self.project_profile is not None
            and self.project_profile.parser_status is not None
            and self.project_profile.parser_status is not self.status
        ):
            raise ValueError(
                "ProjectProfile.parser_status must match ParseResult.status."
            )
        return self


class AnalysisResult(BaseModel):
    """Compatibility outcome for one target; verdict and risk are independent."""

    model_config = ConfigDict(frozen=True)

    analysis_id: str = Field(min_length=1)
    target_id: str = Field(min_length=1)
    verdict: Verdict
    risk_level: RiskLevel
    findings: list[Finding] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list)
    analysis_metadata: dict[str, str | int | float | bool | None] = Field(
        default_factory=dict
    )
    validation_status: ValidationStatus = ValidationStatus.NOT_RUN

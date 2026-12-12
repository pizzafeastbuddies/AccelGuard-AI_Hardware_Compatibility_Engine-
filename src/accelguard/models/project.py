"""Project-level inputs for manifest-based analysis."""

from pydantic import BaseModel, ConfigDict, Field

from accelguard.models.dependency import Dependency
from accelguard.models.enums import ParseStatus


class ProjectProfile(BaseModel):
    """Project metadata and the normalized dependencies supplied to analysis."""

    model_config = ConfigDict(frozen=True)

    project_id: str = Field(min_length=1)
    project_name: str = Field(min_length=1)
    source_manifests: list[str] = Field(default_factory=list)
    dependencies: list[Dependency] = Field(default_factory=list)
    python_requirement: str | None = None
    parser_status: ParseStatus | None = None
    warnings: list[str] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)


# Legacy import alias; constructor fields follow the canonical schema.
Project = ProjectProfile

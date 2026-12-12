"""Project-level inputs for manifest-based analysis."""

from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field


class Project(BaseModel):
    """A project identity and its explicitly selected manifest files."""

    model_config = ConfigDict(frozen=True)

    name: str
    root_path: Path
    manifest_paths: list[Path] = Field(default_factory=list)

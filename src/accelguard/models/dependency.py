"""Normalized dependency declaration with its original manifest evidence."""

from pydantic import BaseModel, ConfigDict, Field

from accelguard.models.enums import DependencySourceType, PackageManager

ScalarMetadata = str | int | float | bool | None


class Dependency(BaseModel):
    """A normalized package name plus the source declaration it came from."""

    model_config = ConfigDict(frozen=True)

    normalized_name: str = Field(min_length=1)
    original_name: str = Field(min_length=1)
    package_manager: PackageManager
    version_specifier: str | None = None
    source_file: str = Field(min_length=1)
    raw_manifest_entry: str = Field(min_length=1)
    source_type: DependencySourceType
    environment_marker: str | None = None
    platform_selector: str | None = None
    extras: list[str] = Field(default_factory=list)
    additional_metadata: dict[str, ScalarMetadata] = Field(default_factory=dict)

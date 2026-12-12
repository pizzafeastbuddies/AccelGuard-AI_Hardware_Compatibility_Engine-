"""Requested hardware and software target data contract."""

from pydantic import BaseModel, ConfigDict, Field

from accelguard.models.enums import OperatingSystem
from accelguard.models.hardware_metadata import HardwareCompleteness, ProvenanceRecord


class HardwareProfile(BaseModel):
    """A target profile; unknown hardware facts remain unset."""

    model_config = ConfigDict(frozen=True)

    target_id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    operating_system: OperatingSystem | None = None
    os_version: str | None = None
    architecture: str | None = None
    vendor: str | None = None
    device_type: str | None = None
    device_name: str | None = None
    compute_backend: str | None = None
    driver_version: str | None = None
    runtime_version: str | None = None
    python_version: str | None = None
    framework_versions: dict[str, str] = Field(default_factory=dict)
    provenance: dict[str, ProvenanceRecord] = Field(default_factory=dict)
    completeness: HardwareCompleteness = Field(default_factory=HardwareCompleteness)
    preset_id: str | None = None


# Legacy import alias; constructor fields follow the canonical schema.
HardwareTarget = HardwareProfile

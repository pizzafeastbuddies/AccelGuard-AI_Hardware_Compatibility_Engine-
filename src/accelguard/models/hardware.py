"""Requested hardware target data contract."""

from pydantic import BaseModel, ConfigDict, Field


class HardwareTarget(BaseModel):
    """User-selected target facts and explicit custom overrides."""

    model_config = ConfigDict(frozen=True)

    name: str
    vendor: str | None = None
    gpu_model: str | None = None
    operating_system: str | None = None
    python_version: str | None = None
    driver_version: str | None = None
    runtime_versions: dict[str, str] = Field(default_factory=dict)
    custom_overrides: dict[str, str] = Field(default_factory=dict)

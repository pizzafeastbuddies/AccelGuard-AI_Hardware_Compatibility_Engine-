"""Declared dependency data contract."""

from pydantic import BaseModel, ConfigDict, Field


class Dependency(BaseModel):
    """A dependency declaration without a resolved or installed version."""

    model_config = ConfigDict(frozen=True)

    name: str
    version_specifier: str | None = None
    extras: list[str] = Field(default_factory=list)
    marker: str | None = None
    source: str | None = None

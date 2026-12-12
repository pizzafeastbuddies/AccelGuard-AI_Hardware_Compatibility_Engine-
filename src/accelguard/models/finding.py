"""Evidence-bearing compatibility finding data contract."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Finding(BaseModel):
    """A future rule result with evidence and an optional recommendation."""

    model_config = ConfigDict(frozen=True)

    rule_id: str
    title: str
    severity: Literal["info", "low", "medium", "high", "critical", "unknown"]
    summary: str
    evidence: list[str] = Field(default_factory=list)
    recommendation: str | None = None

"""Parser interface for requirements.txt manifests."""

from pathlib import Path

from accelguard.models.dependency import Dependency


def parse_requirements(path: Path) -> list[Dependency]:
    """Parse a requirements.txt file (not implemented yet)."""
    raise NotImplementedError("requirements.txt parsing is planned.")

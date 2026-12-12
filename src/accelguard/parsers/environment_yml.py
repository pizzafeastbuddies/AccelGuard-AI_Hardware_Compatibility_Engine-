"""Parser interface for Conda environment YAML manifests."""

from pathlib import Path

from accelguard.models.dependency import Dependency


def parse_environment_yml(path: Path) -> list[Dependency]:
    """Parse an environment.yml file (not implemented yet)."""
    raise NotImplementedError("environment.yml parsing is planned.")

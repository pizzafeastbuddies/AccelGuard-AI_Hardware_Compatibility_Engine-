"""Dependency normalization boundary shared by manifest parsers."""

from accelguard.models.dependency import Dependency


def normalize_dependency(dependency: Dependency) -> Dependency:
    """Normalize a declaration consistently (not implemented yet)."""
    raise NotImplementedError("Dependency normalization is planned.")

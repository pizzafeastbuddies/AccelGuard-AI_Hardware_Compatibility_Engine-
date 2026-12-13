"""Dependency normalization shared by manifest parsers."""

from packaging.utils import canonicalize_name

from accelguard.models.dependency import Dependency


def normalize_dependency(dependency: Dependency) -> Dependency:
    """Canonicalize the package name and extras without losing source evidence."""
    normalized_name = canonicalize_name(dependency.original_name)
    normalized_extras = sorted({canonicalize_name(extra) for extra in dependency.extras})
    if (
        dependency.normalized_name == normalized_name
        and dependency.extras == normalized_extras
    ):
        return dependency
    return dependency.model_copy(
        update={
            "normalized_name": normalized_name,
            "extras": normalized_extras,
        }
    )

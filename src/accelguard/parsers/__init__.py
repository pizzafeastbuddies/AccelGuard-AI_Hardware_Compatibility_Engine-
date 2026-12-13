"""Static manifest parsing entry points."""

from accelguard.parsers.environment_yml import (
    parse_environment_yml,
    parse_environment_yml_text,
)
from accelguard.parsers.pyproject import (
    parse_pyproject,
    parse_pyproject_file,
    parse_pyproject_text,
)
from accelguard.parsers.requirements import (
    parse_requirements,
    parse_requirements_text,
)

__all__ = [
    "parse_environment_yml",
    "parse_environment_yml_text",
    "parse_pyproject",
    "parse_pyproject_file",
    "parse_pyproject_text",
    "parse_requirements",
    "parse_requirements_text",
]

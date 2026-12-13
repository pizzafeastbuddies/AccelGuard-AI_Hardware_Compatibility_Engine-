"""Static manifest parsers: requirements.txt and environment.yml.

Parsers never install packages, solve environments, or fetch remote files.
"""

from accelguard.parsers.base import ManifestParseError, ManifestParseOutput
from accelguard.parsers.environment_yml import (
    parse_environment_yml,
    parse_environment_yml_file,
    parse_environment_yml_text,
)
from accelguard.parsers.normalizer import (
    extract_pinned_version,
    normalize_dependency,
    normalize_package_name,
    normalize_version_specifier,
)
from accelguard.parsers.pyproject import (
    parse_pyproject,
    parse_pyproject_file,
    parse_pyproject_text,
)
from accelguard.parsers.project import (
    SUPPORTED_MANIFEST_TYPES,
    build_parse_result,
    detect_manifest_type,
    parse_manifest_file,
    parse_manifest_text,
    parse_project,
    scan_project,
)
from accelguard.parsers.pyproject import (
    parse_pyproject,
    parse_pyproject_file,
    parse_pyproject_text,
)
from accelguard.parsers.request import (
    AnalysisRequest,
    AnalysisRequestError,
    parse_analysis_request,
)
from accelguard.parsers.requirements import (
    parse_requirements,
    parse_requirements_file,
    parse_requirements_text,
)

__all__ = [
    "SUPPORTED_MANIFEST_TYPES",
    "AnalysisRequest",
    "AnalysisRequestError",
    "ManifestParseError",
    "ManifestParseOutput",
    "build_parse_result",
    "detect_manifest_type",
    "extract_pinned_version",
    "normalize_dependency",
    "normalize_package_name",
    "normalize_version_specifier",
    "parse_pyproject",
    "parse_pyproject_file",
    "parse_pyproject_text",
    "parse_pyproject",
    "parse_pyproject_file",
    "parse_pyproject_text",
    "parse_analysis_request",
    "parse_environment_yml",
    "parse_environment_yml_file",
    "parse_environment_yml_text",
    "parse_manifest_file",
    "parse_manifest_text",
    "parse_project",
    "parse_requirements",
    "parse_requirements_file",
    "parse_requirements_text",
    "scan_project",
]

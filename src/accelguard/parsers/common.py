"""Shared result construction for static manifest parsers."""

from accelguard.models.dependency import Dependency
from accelguard.models.enums import ParseStatus
from accelguard.models.parse_metadata import UnsupportedManifestEntry
from accelguard.models.project import ProjectProfile
from accelguard.models.result import ParseResult


def build_parse_result(
    *,
    project_id: str,
    project_name: str,
    source_file: str,
    dependencies: list[Dependency],
    unsupported_entries: list[UnsupportedManifestEntry],
    python_requirement: str | None = None,
    warnings: list[str] | None = None,
    errors: list[str] | None = None,
) -> ParseResult:
    parse_errors = list(errors or [])
    parse_warnings = list(warnings or [])
    if dependencies:
        status = (
            ParseStatus.PARTIAL
            if parse_errors or unsupported_entries
            else ParseStatus.SUCCESS
        )
    elif parse_errors or unsupported_entries:
        status = ParseStatus.FAILED
    else:
        status = ParseStatus.SUCCESS

    parse_warnings.extend(
        (
            f"{entry.source_file}:{entry.line_number or '?'}: "
            f"{entry.raw_manifest_entry!r} ({entry.reason})"
        )
        for entry in unsupported_entries
    )
    profile = ProjectProfile(
        project_id=project_id,
        project_name=project_name,
        source_manifests=[source_file],
        dependencies=dependencies,
        python_requirement=python_requirement,
        parser_status=status,
        warnings=parse_warnings,
        errors=parse_errors,
    )
    return ParseResult(
        status=status,
        project_profile=profile,
        warnings=parse_warnings,
        errors=parse_errors,
        parsed_count=len(dependencies),
        unsupported_count=len(unsupported_entries),
        unsupported_entries=unsupported_entries,
    )

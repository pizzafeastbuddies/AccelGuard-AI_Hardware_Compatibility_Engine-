"""Manifest detection and ``ProjectProfile`` / ``ParseResult`` construction."""

import re
from collections import defaultdict
from collections.abc import Iterable
from pathlib import Path, PurePath

from accelguard.models import ParseResult, ParseStatus, ProjectProfile
from accelguard.parsers.base import ManifestParseOutput
from accelguard.parsers.environment_yml import (
    parse_environment_yml_file,
    parse_environment_yml_text,
)
from accelguard.parsers.requirements import (
    parse_requirements_file,
    parse_requirements_text,
)

REQUIREMENTS_TXT = "requirements.txt"
ENVIRONMENT_YML = "environment.yml"
SUPPORTED_MANIFEST_TYPES = (REQUIREMENTS_TXT, ENVIRONMENT_YML)

_MANIFEST_TYPE_ALIASES = {
    "requirements.txt": REQUIREMENTS_TXT,
    "requirements": REQUIREMENTS_TXT,
    "environment.yml": ENVIRONMENT_YML,
    "environment.yaml": ENVIRONMENT_YML,
    "environment": ENVIRONMENT_YML,
}
_REQUIREMENTS_DIRECTORY = "requirements"


def resolve_manifest_type(manifest_type: str) -> str:
    """Map a declared manifest type to a supported one, or raise ``ValueError``."""
    resolved = _MANIFEST_TYPE_ALIASES.get(manifest_type.strip().lower())
    if resolved is None:
        supported = ", ".join(SUPPORTED_MANIFEST_TYPES)
        raise ValueError(
            f"Unsupported manifest type '{manifest_type}'. Supported: {supported}."
        )
    return resolved


def detect_manifest_type(path: Path | str) -> str | None:
    """Infer the manifest type from a filename; ``None`` when unsupported."""
    pure = PurePath(path)
    name = pure.name.lower()
    if name in ("environment.yml", "environment.yaml"):
        return ENVIRONMENT_YML
    if name.endswith(".txt") and (
        name.startswith("requirements")
        or pure.parent.name.lower() == _REQUIREMENTS_DIRECTORY
    ):
        return REQUIREMENTS_TXT
    return None


def scan_project(root: Path) -> list[Path]:
    """Detect supported manifests in a project root, without recursing.

    Finds ``requirements*.txt``, ``environment.yml`` / ``environment.yaml`` in
    the root and ``*.txt`` in a ``requirements/`` folder. Virtual environments
    and nested projects are deliberately not searched. The result is sorted
    by relative path.
    """
    root = Path(root)
    if not root.is_dir():
        raise NotADirectoryError(f"Project root is not a directory: {root}")

    candidates = [entry for entry in root.iterdir() if entry.is_file()]
    requirements_dir = root / _REQUIREMENTS_DIRECTORY
    if requirements_dir.is_dir():
        candidates.extend(entry for entry in requirements_dir.iterdir() if entry.is_file())

    manifests = [path for path in candidates if detect_manifest_type(path) is not None]
    return sorted(manifests, key=lambda path: path.relative_to(root).as_posix().lower())


def _slugify(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "project"


def parse_manifest_file(
    path: Path,
    *,
    root: Path | None = None,
    manifest_type: str | None = None,
) -> ManifestParseOutput:
    """Parse one manifest on disk; ``source_file`` is relative to ``root``."""
    path = Path(path)
    root = Path(root) if root is not None else path.parent
    try:
        source_file = path.resolve().relative_to(root.resolve()).as_posix()
    except ValueError:
        source_file = path.name

    kind = resolve_manifest_type(manifest_type) if manifest_type else detect_manifest_type(path)
    if kind == REQUIREMENTS_TXT:
        return parse_requirements_file(path, source_file, root_dir=root)
    if kind == ENVIRONMENT_YML:
        return parse_environment_yml_file(path, source_file, root_dir=root)
    return ManifestParseOutput(
        source_file=source_file,
        errors=[f"{source_file}: unsupported manifest type."],
        fatal=True,
    )


def _drop_included_manifests(
    outputs: list[ManifestParseOutput],
) -> list[ManifestParseOutput]:
    """Avoid double-counting a manifest that another manifest ``-r`` includes."""
    included = {
        included_file
        for output in outputs
        for included_file in output.included_files
        if included_file != output.source_file
    }
    kept = [output for output in outputs if output.source_file not in included]
    return kept or outputs


def _conflicting_declaration_warnings(outputs: list[ManifestParseOutput]) -> list[str]:
    declarations: dict[str, set[str]] = defaultdict(set)
    for output in outputs:
        for dependency in output.dependencies:
            declarations[dependency.normalized_name].add(
                f"{dependency.package_manager.value}:"
                f"{dependency.version_specifier or '(any)'} in {dependency.source_file}"
            )
    warnings = []
    for name, variants in sorted(declarations.items()):
        constraints = {
            variant.split(" in ", 1)[0].split(":", 1)[1] for variant in variants
        }
        if len(constraints) > 1:
            warnings.append(
                f"'{name}' is declared with different constraints: "
                + "; ".join(sorted(variants))
            )
    return warnings


def build_parse_result(
    outputs: Iterable[ManifestParseOutput],
    *,
    project_id: str | None = None,
    project_name: str | None = None,
) -> ParseResult:
    """Combine manifest outputs into a ``ParseResult`` with its ``ProjectProfile``.

    Status is ``failed`` when nothing could be parsed and something went
    wrong, ``partial`` when some entries or manifests were not understood,
    and ``success`` otherwise. A failed result carries no profile.
    """
    outputs = _drop_included_manifests(list(outputs))
    dependencies = [dep for output in outputs for dep in output.dependencies]
    unsupported = [entry for output in outputs for entry in output.unsupported_entries]
    errors = [error for output in outputs for error in output.errors]
    warnings = [warning for output in outputs for warning in output.warnings]
    warnings.extend(_conflicting_declaration_warnings(outputs))

    if not outputs:
        errors.append("No supported manifest (requirements.txt or environment.yml) was found.")

    if not dependencies and (errors or unsupported):
        status = ParseStatus.FAILED
    elif errors or unsupported:
        status = ParseStatus.PARTIAL
    else:
        status = ParseStatus.SUCCESS
        if not dependencies:
            warnings.append("No dependencies were declared in the supplied manifests.")

    profile: ProjectProfile | None = None
    if status is not ParseStatus.FAILED:
        name = project_name or next(
            (o.environment_name for o in outputs if o.environment_name), None
        ) or "Unnamed project"
        source_manifests: list[str] = []
        for output in outputs:
            for manifest in (output.source_file, *output.included_files):
                if manifest not in source_manifests:
                    source_manifests.append(manifest)
        profile = ProjectProfile(
            project_id=project_id or _slugify(name),
            project_name=name,
            source_manifests=source_manifests,
            dependencies=dependencies,
            python_requirement=next(
                (o.python_requirement for o in outputs if o.python_requirement), None
            ),
            parser_status=status,
            warnings=warnings,
            errors=errors,
        )

    return ParseResult(
        status=status,
        project_profile=profile,
        warnings=warnings,
        errors=errors,
        parsed_count=len(dependencies),
        unsupported_count=len(unsupported),
        unsupported_entries=unsupported,
    )


def parse_project(
    root: Path,
    *,
    manifests: Iterable[Path] | None = None,
    project_id: str | None = None,
    project_name: str | None = None,
) -> ParseResult:
    """Scan (or use the given) manifests under ``root`` and build a ParseResult."""
    root = Path(root)
    if manifests is None:
        try:
            manifest_paths = scan_project(root)
        except NotADirectoryError as exc:
            return ParseResult(status=ParseStatus.FAILED, errors=[str(exc)])
    else:
        manifest_paths = [root / path for path in manifests]

    outputs = [parse_manifest_file(path, root=root) for path in manifest_paths]
    return build_parse_result(
        outputs,
        project_id=project_id,
        project_name=project_name or root.resolve().name,
    )


def parse_manifest_text(
    text: str,
    manifest_type: str,
    *,
    project_id: str | None = None,
    project_name: str | None = None,
    source_file: str | None = None,
) -> ParseResult:
    """Parse manifest content supplied inline (for example from an API request).

    ``-r`` includes cannot be resolved without a directory and are reported
    as unsupported entries.
    """
    kind = resolve_manifest_type(manifest_type)
    if kind == REQUIREMENTS_TXT:
        output = parse_requirements_text(text, source_file or REQUIREMENTS_TXT)
    else:
        output = parse_environment_yml_text(text, source_file or ENVIRONMENT_YML)
    return build_parse_result([output], project_id=project_id, project_name=project_name)

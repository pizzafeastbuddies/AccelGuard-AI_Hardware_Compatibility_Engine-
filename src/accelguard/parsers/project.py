"""Manifest detection and ``ProjectProfile`` / ``ParseResult`` construction."""

import re
from collections import defaultdict
from collections.abc import Iterable
from pathlib import Path, PurePath

from accelguard.models import Dependency, ParseResult, ParseStatus, ProjectProfile
from accelguard.parsers.base import ManifestParseOutput, read_manifest_text
from accelguard.parsers.environment_yml import (
    parse_environment_yml_file,
    parse_environment_yml_text,
)
from accelguard.parsers.pyproject import parse_pyproject_text
from accelguard.parsers.requirements import (
    parse_requirements_file,
    parse_requirements_text,
)

REQUIREMENTS_TXT = "requirements.txt"
ENVIRONMENT_YML = "environment.yml"
PYPROJECT_TOML = "pyproject.toml"
SUPPORTED_MANIFEST_TYPES = (REQUIREMENTS_TXT, ENVIRONMENT_YML, PYPROJECT_TOML)

_MANIFEST_TYPE_ALIASES = {
    "requirements.txt": REQUIREMENTS_TXT,
    "requirements": REQUIREMENTS_TXT,
    "environment.yml": ENVIRONMENT_YML,
    "environment.yaml": ENVIRONMENT_YML,
    "environment": ENVIRONMENT_YML,
    "pyproject.toml": PYPROJECT_TOML,
    "pyproject": PYPROJECT_TOML,
}
_REQUIREMENTS_DIRECTORY = "requirements"
_CONSTRAINT_NAME_PREFIXES = ("constraint-", "constraints-", "constraint_", "constraints_", "pinned-", "pinned_", "pins-", "pins_")
_CONSTRAINT_NAMES = {
    "constraint.txt",
    "constraints.txt",
    "constraints.in",
    "constraint.in",
    "pinned.txt",
    "pins.txt",
}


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
    if name == PYPROJECT_TOML:
        return PYPROJECT_TOML
    if name.endswith(".txt") and name in _CONSTRAINT_NAMES:
        return None
    if name.startswith(_CONSTRAINT_NAME_PREFIXES):
        return None
    if name.endswith(".txt") and (
        name.startswith("requirements")
        or pure.parent.name.lower() == _REQUIREMENTS_DIRECTORY
    ):
        return REQUIREMENTS_TXT
    return None


def scan_project(root: Path) -> list[Path]:
    """Detect supported manifests in a project root, without recursing.

    Finds ``requirements*.txt``, ``pyproject.toml``, and ``environment.yml`` /
    ``environment.yaml`` in the root, plus ``*.txt`` in a ``requirements/``
    folder. Virtual environments and nested projects are deliberately not
    searched. The result is sorted by relative path.
    """
    root = Path(root)
    if not root.is_dir():
        raise NotADirectoryError(f"Project root is not a directory: {root}")
    try:
        root = root.resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        raise NotADirectoryError(f"Project root is not a directory: {root}") from exc

    candidates: list[Path] = []
    for entry in root.iterdir():
        resolved = _resolve_contained_candidate(entry, root)
        if resolved is not None and resolved.is_file():
            candidates.append(resolved)
    requirements_dir = root / _REQUIREMENTS_DIRECTORY
    requirements_dir_resolved = _resolve_contained_candidate(requirements_dir, root)
    if requirements_dir_resolved is not None and requirements_dir_resolved.is_dir():
        for entry in requirements_dir_resolved.iterdir():
            resolved = _resolve_contained_candidate(entry, root)
            if resolved is not None and resolved.is_file():
                candidates.append(resolved)

    manifests = [path for path in candidates if detect_manifest_type(path) is not None]
    return sorted(manifests, key=lambda path: path.relative_to(root).as_posix().lower())


def _resolve_contained_candidate(path: Path, root: Path) -> Path | None:
    """Resolve a candidate and return it only when it remains under ``root``."""
    try:
        resolved = path.resolve(strict=False)
        resolved.relative_to(root)
        return resolved
    except (OSError, RuntimeError, ValueError):
        return None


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
    root_resolved = root.resolve(strict=False)
    try:
        path_resolved = path.resolve(strict=False)
        path_resolved.relative_to(root_resolved)
    except (OSError, RuntimeError, ValueError):
        source_file = path.name
        return ManifestParseOutput(
            source_file=source_file,
            errors=[f"{source_file}: manifest is outside the project directory."],
            fatal=True,
        )
    path = path_resolved
    root = root_resolved
    try:
        source_file = path.relative_to(root).as_posix()
    except ValueError:
        source_file = path.name

    kind = resolve_manifest_type(manifest_type) if manifest_type else detect_manifest_type(path)
    if kind == REQUIREMENTS_TXT:
        return parse_requirements_file(path, source_file, root_dir=root)
    if kind == ENVIRONMENT_YML:
        return parse_environment_yml_file(path, source_file, root_dir=root)
    if kind == PYPROJECT_TOML:
        try:
            text = read_manifest_text(path)
        except (OSError, UnicodeError) as exc:
            return ManifestParseOutput(
                source_file=source_file,
                errors=[f"{source_file}: could not read manifest: {exc}"],
                fatal=True,
            )
        parsed = parse_pyproject_text(text, source_file=source_file)
        profile = parsed.project_profile
        return ManifestParseOutput(
            source_file=source_file,
            dependencies=list(profile.dependencies) if profile is not None else [],
            unsupported_entries=list(parsed.unsupported_entries),
            warnings=list(parsed.warnings),
            errors=list(parsed.errors),
            python_requirement=(
                profile.python_requirement if profile is not None else None
            ),
            fatal=parsed.status is ParseStatus.FAILED,
        )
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


def _deduplicate_dependencies(
    dependencies: Iterable[Dependency],
) -> list[Dependency]:
    """Deduplicate exact declarations while retaining one source record."""
    deduplicated: list[Dependency] = []
    seen: set[tuple[object, ...]] = set()
    for dependency in dependencies:
        key = (
            dependency.package_manager,
            dependency.normalized_name,
            dependency.version_specifier,
            dependency.source_file,
            dependency.source_type,
            dependency.environment_marker,
            tuple(sorted(dependency.extras)),
        )
        if key not in seen:
            seen.add(key)
            deduplicated.append(dependency)
    return deduplicated


def _deduplicate_unsupported_entries(
    entries: Iterable,
) -> list:
    deduplicated: list = []
    seen: set[tuple[str, str, int | None]] = set()
    for entry in entries:
        key = (
            entry.source_file,
            entry.raw_manifest_entry,
            entry.line_number,
        )
        if key not in seen:
            seen.add(key)
            deduplicated.append(entry)
    return deduplicated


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
    fallback_project_name: str | None = None,
) -> ParseResult:
    """Combine manifest outputs into a ``ParseResult`` with its ``ProjectProfile``.

    Status is ``failed`` when nothing could be parsed and something went
    wrong, ``partial`` when some entries or manifests were not understood,
    and ``success`` otherwise. A failed result carries no profile.
    """
    outputs = _drop_included_manifests(list(outputs))
    dependencies = _deduplicate_dependencies(
        dep for output in outputs for dep in output.dependencies
    )
    unsupported = _deduplicate_unsupported_entries(
        entry for output in outputs for entry in output.unsupported_entries
    )
    errors = [error for output in outputs for error in output.errors]
    warnings = [warning for output in outputs for warning in output.warnings]
    warnings.extend(_conflicting_declaration_warnings(outputs))

    if not outputs:
        errors.append(
            "No supported manifest (requirements.txt, environment.yml, "
            "or pyproject.toml) was found."
        )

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
        name = (
            project_name
            or fallback_project_name
            or next((o.environment_name for o in outputs if o.environment_name), None)
            or "Unnamed project"
        )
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
        root_resolved = root.resolve(strict=False)
        manifest_paths = []
        for path in manifests:
            candidate = Path(path)
            if not candidate.is_absolute():
                candidate = root_resolved / candidate
            try:
                resolved = candidate.resolve(strict=False)
                resolved.relative_to(root_resolved)
            except (OSError, RuntimeError, ValueError):
                continue
            manifest_paths.append(resolved)

    outputs = [parse_manifest_file(path, root=root) for path in manifest_paths]
    if manifests is not None and not manifest_paths:
        outputs = [
            ManifestParseOutput(
                source_file="",
                errors=["No supported manifest under the project directory was found."],
                fatal=True,
            )
        ]
    return build_parse_result(
        outputs,
        project_id=project_id,
        project_name=project_name,
        fallback_project_name=root.resolve().name,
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
    elif kind == ENVIRONMENT_YML:
        output = parse_environment_yml_text(text, source_file or ENVIRONMENT_YML)
    else:
        parsed = parse_pyproject_text(
            text,
            source_file=source_file or PYPROJECT_TOML,
            project_id=project_id or "manifest",
            project_name=project_name or "Manifest",
        )
        profile = parsed.project_profile
        output = ManifestParseOutput(
            source_file=source_file or PYPROJECT_TOML,
            dependencies=list(profile.dependencies) if profile is not None else [],
            unsupported_entries=list(parsed.unsupported_entries),
            warnings=list(parsed.warnings),
            errors=list(parsed.errors),
            python_requirement=(
                profile.python_requirement if profile is not None else None
            ),
            fatal=parsed.status is ParseStatus.FAILED,
        )
    return build_parse_result([output], project_id=project_id, project_name=project_name)

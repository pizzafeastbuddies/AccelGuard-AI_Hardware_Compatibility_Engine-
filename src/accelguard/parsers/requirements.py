"""Static parser for requirements.txt manifest text."""

import re
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from packaging.requirements import InvalidRequirement, Requirement

from accelguard.models.dependency import Dependency
from accelguard.models.enums import DependencySourceType, PackageManager
from accelguard.models.parse_metadata import UnsupportedManifestEntry
from accelguard.models.result import ParseResult
from accelguard.parsers.common import build_parse_result
from accelguard.parsers.normalizer import normalize_dependency

_HASH_LENGTHS = {"sha256": 64, "sha384": 96, "sha512": 128}
_HASH_OPTION = re.compile(r"--hash(?:=|\s+)([^\s]+)")
_EDITABLE_OPTION = re.compile(r"^(?:-e\s+|--editable(?:=|\s+))(.+)$")


def parse_requirements(path: Path) -> list[Dependency]:
    """Read and parse a requirements file; include directives are never followed."""
    result = parse_requirements_text(
        path.read_text(encoding="utf-8"),
        source_file=path.name or "requirements.txt",
        project_id="manifest",
        project_name=path.stem or "Manifest",
    )
    profile = result.project_profile
    return profile.dependencies if profile is not None else []


def _logical_lines(text: str) -> list[tuple[int, str]]:
    lines: list[tuple[int, str]] = []
    pending = ""
    start_line = 1
    for line_number, raw_line in enumerate(text.splitlines(), start=1):
        if not pending:
            start_line = line_number
        stripped = raw_line.strip()
        pending = f"{pending} {stripped[:-1].strip()}".strip() if stripped.endswith("\\") else f"{pending} {stripped}".strip()
        if stripped.endswith("\\"):
            continue
        lines.append((start_line, pending))
        pending = ""
    if pending:
        lines.append((start_line, pending))
    return lines


def parse_requirement_text(
    raw_entry: str,
    *,
    source_file: str,
) -> Dependency:
    """Parse a single PEP 508 requirement without resolving or fetching it."""
    requirement = Requirement(raw_entry)
    url = requirement.url
    source_type = DependencySourceType.REGISTRY
    metadata: dict[str, str] = {}
    if url:
        metadata["url"] = url
        if url.lower().startswith("git+"):
            source_type = DependencySourceType.GIT
        elif url.lower().startswith("file:"):
            source_type = DependencySourceType.LOCAL
        else:
            source_type = DependencySourceType.OTHER

    dependency = Dependency(
        normalized_name=requirement.name,
        original_name=requirement.name,
        package_manager=PackageManager.PIP,
        version_specifier=str(requirement.specifier) or None,
        source_file=source_file,
        raw_manifest_entry=raw_entry,
        source_type=source_type,
        environment_marker=str(requirement.marker) if requirement.marker else None,
        extras=sorted(requirement.extras),
        additional_metadata=metadata,
    )
    return normalize_dependency(dependency)


def parse_pip_requirement_entry(raw_entry: str, *, source_file: str) -> Dependency:
    """Parse a pip requirement, retaining supported hash and editable metadata."""
    entry, hashes = _extract_hash_options(raw_entry.strip())
    editable_match = _EDITABLE_OPTION.match(entry)
    editable = editable_match is not None
    requirement_text = editable_match.group(1).strip() if editable_match else entry
    if not requirement_text:
        raise ValueError("Editable requirement is empty.")
    if not editable and requirement_text.startswith("-"):
        raise ValueError("Pip options and included files are not followed or executed.")

    try:
        dependency = parse_requirement_text(requirement_text, source_file=source_file)
    except InvalidRequirement as error:
        if not editable:
            raise
        url = urlsplit(requirement_text)
        egg_values = parse_qs(url.fragment).get("egg", [])
        if not egg_values or not (
            url.scheme.startswith(("git+", "hg+", "svn+", "bzr+"))
            or url.scheme == "file"
        ):
            raise ValueError(
                "Editable references must identify a package name without reading project files."
            ) from error
        try:
            dependency = parse_requirement_text(
                f"{egg_values[0]} @ {requirement_text}",
                source_file=source_file,
            )
        except InvalidRequirement as egg_error:
            raise ValueError("Editable VCS reference has an invalid egg package name.") from egg_error

    metadata = dict(dependency.additional_metadata)
    if hashes:
        metadata["hashes"] = " ".join(hashes)
    if editable:
        metadata["editable"] = True
    return dependency.model_copy(
        update={
            "raw_manifest_entry": raw_entry,
            "additional_metadata": metadata,
        }
    )


def _extract_hash_options(entry: str) -> tuple[str, list[str]]:
    match = _HASH_OPTION.search(entry)
    if match is None or match.start() == 0 or not entry[match.start() - 1].isspace():
        return entry, []

    requirement = entry[:match.start()].rstrip()
    options = entry[match.start():].strip()
    hashes: list[str] = []
    position = 0
    while position < len(options):
        option_match = _HASH_OPTION.match(options, position)
        if option_match is None:
            raise ValueError("Hash options must follow the requirement and contain a digest.")

        hash_value = option_match.group(1)
        algorithm, separator, digest = hash_value.partition(":")
        expected_length = _HASH_LENGTHS.get(algorithm.lower())
        if (
            not separator
            or expected_length is None
            or len(digest) != expected_length
            or not re.fullmatch(r"[0-9a-fA-F]+", digest)
        ):
            raise ValueError("Only valid SHA-256, SHA-384, or SHA-512 hashes are supported.")
        hashes.append(f"{algorithm.lower()}:{digest.lower()}")
        position = option_match.end()
        while position < len(options) and options[position].isspace():
            position += 1
        if position < len(options) and not options.startswith("--hash", position):
            raise ValueError("Unsupported pip option after a hash declaration.")

    return requirement, hashes


def parse_requirements_text(
    text: str,
    *,
    source_file: str = "requirements.txt",
    project_id: str = "manifest",
    project_name: str = "Manifest",
) -> ParseResult:
    """Parse requirement declarations as data and retain unrecognized entries."""
    dependencies: list[Dependency] = []
    unsupported_entries: list[UnsupportedManifestEntry] = []

    for line_number, logical_line in _logical_lines(text):
        entry = re.sub(r"\s+#.*$", "", logical_line).strip()
        if not entry or entry.startswith("#"):
            continue
        try:
            dependencies.append(
                parse_pip_requirement_entry(entry, source_file=source_file)
            )
        except InvalidRequirement as error:
            unsupported_entries.append(
                UnsupportedManifestEntry(
                    source_file=source_file,
                    raw_manifest_entry=entry,
                    reason=f"Unsupported requirement syntax: {error}",
                    line_number=line_number,
                )
            )
        except ValueError as error:
            unsupported_entries.append(
                UnsupportedManifestEntry(
                    source_file=source_file,
                    raw_manifest_entry=entry,
                    reason=str(error),
                    line_number=line_number,
                )
            )

    return build_parse_result(
        project_id=project_id,
        project_name=project_name,
        source_file=source_file,
        dependencies=dependencies,
        unsupported_entries=unsupported_entries,
    )

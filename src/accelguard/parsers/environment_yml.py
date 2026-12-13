"""Parser for Conda ``environment.yml`` manifests.

Conda match specs (``numpy>=1.26``, ``python=3.11``,
``pytorch::pytorch=2.5.0=py3.11_cuda12.1*``) become conda dependencies; the
nested ``pip:`` section is parsed with the requirements.txt rules. No conda
solver is run, so declared constraints are recorded exactly as written.
"""

import re
from pathlib import Path

import yaml

from accelguard.models import (
    Dependency,
    DependencySourceType,
    PackageManager,
    UnsupportedManifestEntry,
)
from accelguard.parsers.base import (
    ManifestParseError,
    ManifestParseOutput,
    read_manifest_text,
)
from accelguard.parsers.normalizer import (
    conda_version_to_pep440,
    normalize_dependency,
)
from accelguard.parsers.requirements import ScalarMetadata, parse_requirement_lines

_CONDA_SPEC = re.compile(
    r"^(?:(?P<channel>[^\s:]+)::)?"
    r"(?P<name>[A-Za-z0-9_][A-Za-z0-9_.\-]*)"
    r"(?P<rest>.*)$"
)
_OPERATOR_START = ("=", "<", ">", "!", "~")


class _CondaSpec:
    __slots__ = ("channel", "name", "version", "build")

    def __init__(
        self,
        channel: str | None,
        name: str,
        version: str | None,
        build: str | None,
    ) -> None:
        self.channel = channel
        self.name = name
        self.version = version
        self.build = build


def parse_conda_spec(spec: str) -> _CondaSpec | str:
    """Split a conda match spec; returns a reason string when unsupported."""
    match = _CONDA_SPEC.match(spec.strip())
    if match is None:
        return "Unrecognized conda match spec."
    channel, name, rest = match.group("channel"), match.group("name"), match.group("rest")
    stripped = rest.strip()
    version: str | None = None
    build: str | None = None

    if not stripped:
        pass
    elif "[" in stripped:
        return "Bracketed conda match-spec options are not supported."
    elif stripped.startswith(_OPERATOR_START):
        compact = re.sub(r"\s+", "", stripped)
        if compact.startswith("==") or (compact.startswith("=") and compact[1:2] != "="):
            operator = "==" if compact.startswith("==") else "="
            body, _, build_part = compact[len(operator):].partition("=")
            if not body:
                return "Conda match spec has an operator without a version."
            version = operator + body
            build = build_part or None
        else:
            version = compact
    elif rest[:1].isspace():
        tokens = stripped.split()
        if len(tokens) > 2:
            return "Unrecognized conda match spec."
        version = tokens[0]
        build = tokens[1] if len(tokens) == 2 else None
    else:
        return "Unrecognized conda match spec."
    return _CondaSpec(channel, name, version, build)


def _locate_entry(lines: list[str], entry: str, cursor: int) -> tuple[int | None, int]:
    """Find the 1-based line of a block-list item, scanning forward only."""
    for index in range(cursor, len(lines)):
        candidate = lines[index].strip()
        if not candidate.startswith("-"):
            continue
        value = re.sub(r"\s+#.*$", "", candidate[1:]).strip().strip("'\"")
        if value == entry:
            return index + 1, index + 1
    return None, cursor


def _unsupported(
    output: ManifestParseOutput,
    raw_entry: str,
    reason: str,
    line_number: int | None = None,
) -> None:
    output.unsupported_entries.append(
        UnsupportedManifestEntry(
            source_file=output.source_file,
            raw_manifest_entry=raw_entry,
            reason=reason,
            line_number=line_number,
        )
    )


def parse_environment_yml_text(
    text: str,
    source_file: str = "environment.yml",
    *,
    base_dir: Path | None = None,
    root_dir: Path | None = None,
) -> ManifestParseOutput:
    """Parse environment.yml content supplied as a string."""
    output = ManifestParseOutput(source_file=source_file)
    try:
        data = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        output.errors.append(f"{source_file}: invalid YAML: {exc}")
        output.fatal = True
        return output

    if data is None:
        output.warnings.append(f"{source_file}: manifest is empty.")
        return output
    if not isinstance(data, dict):
        output.errors.append(f"{source_file}: expected a YAML mapping at the top level.")
        output.fatal = True
        return output

    name = data.get("name")
    if isinstance(name, str) and name.strip():
        output.environment_name = name.strip()

    channels = data.get("channels") or []
    if not isinstance(channels, list):
        output.warnings.append(f"{source_file}: 'channels' is not a list and was ignored.")
        channels = []
    channel_list = " ".join(str(channel) for channel in channels if channel)

    dependencies = data.get("dependencies")
    if dependencies is None:
        output.warnings.append(f"{source_file}: no 'dependencies' section declared.")
        return output
    if not isinstance(dependencies, list):
        output.errors.append(f"{source_file}: 'dependencies' must be a list.")
        output.fatal = True
        return output

    lines = text.splitlines()
    cursor = 0
    for entry in dependencies:
        if isinstance(entry, str):
            line_number, cursor = _locate_entry(lines, entry.strip(), cursor)
            _add_conda_dependency(output, entry.strip(), line_number, channel_list)
        elif isinstance(entry, dict) and "pip" in entry:
            for key in entry:
                if key != "pip":
                    _unsupported(output, f"{key}: {entry[key]}", "Unsupported dependency section.")
            pip_entries = entry["pip"] or []
            if not isinstance(pip_entries, list):
                _unsupported(output, f"pip: {pip_entries}", "'pip' section must be a list.")
                continue
            pip_lines: list[tuple[int | None, str]] = []
            for pip_entry in pip_entries:
                if not isinstance(pip_entry, str) or not pip_entry.strip():
                    _unsupported(output, str(pip_entry), "pip entry is not a string.")
                    continue
                line_number, cursor = _locate_entry(lines, pip_entry.strip(), cursor)
                pip_lines.append((line_number, pip_entry.strip()))
            output.merge(
                parse_requirement_lines(
                    pip_lines,
                    source_file=source_file,
                    base_dir=base_dir,
                    root_dir=root_dir,
                    extra_metadata={"section": "pip"},
                )
            )
        else:
            _unsupported(output, str(entry), "Unsupported dependency entry type.")
    return output


def _add_conda_dependency(
    output: ManifestParseOutput,
    entry: str,
    line_number: int | None,
    channel_list: str,
) -> None:
    if not entry:
        return
    spec = parse_conda_spec(entry)
    if isinstance(spec, str):
        _unsupported(output, entry, spec, line_number)
        return

    metadata: dict[str, ScalarMetadata] = {"section": "conda"}
    if line_number is not None:
        metadata["line_number"] = line_number
    if spec.channel:
        metadata["channel"] = spec.channel
    if spec.build:
        metadata["build"] = spec.build
    if channel_list:
        metadata["environment_channels"] = channel_list

    dependency = normalize_dependency(
        Dependency(
            normalized_name=spec.name,
            original_name=spec.name,
            package_manager=PackageManager.CONDA,
            version_specifier=spec.version,
            source_file=output.source_file,
            raw_manifest_entry=entry,
            source_type=DependencySourceType.REGISTRY,
            additional_metadata=metadata,
        )
    )
    if dependency.normalized_name == "python" and output.python_requirement is None:
        output.python_requirement = conda_version_to_pep440(dependency.version_specifier)
    output.dependencies.append(dependency)


def parse_environment_yml_file(
    path: Path,
    source_file: str | None = None,
    *,
    root_dir: Path | None = None,
) -> ManifestParseOutput:
    """Parse an environment.yml file; read failures are reported, not raised."""
    path = Path(path)
    source_file = source_file or path.name
    try:
        text = read_manifest_text(path)
    except (OSError, UnicodeDecodeError) as exc:
        return ManifestParseOutput(
            source_file=source_file,
            errors=[f"{source_file}: could not read manifest: {exc}"],
            fatal=True,
        )
    return parse_environment_yml_text(
        text,
        source_file,
        base_dir=path.parent,
        root_dir=root_dir or path.parent,
    )


def parse_environment_yml(path: Path) -> list[Dependency]:
    """Parse an environment.yml file into normalized dependencies.

    Unsupported entries are skipped here; use
    :func:`parse_environment_yml_file` to inspect them. Raises
    :class:`ManifestParseError` if the file cannot be read or is not valid
    environment YAML.
    """
    output = parse_environment_yml_file(path)
    if output.fatal:
        raise ManifestParseError("; ".join(output.errors))
    return output.dependencies

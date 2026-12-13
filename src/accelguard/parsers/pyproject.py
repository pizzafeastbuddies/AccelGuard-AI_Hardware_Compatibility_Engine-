"""Static parser for PEP 621 dependency declarations in pyproject.toml."""

import tomllib
from pathlib import Path
from typing import Any

from packaging.requirements import InvalidRequirement

from accelguard.models.dependency import Dependency
from accelguard.models.parse_metadata import UnsupportedManifestEntry
from accelguard.models.result import ParseResult
from accelguard.parsers.common import build_parse_result
from accelguard.parsers.requirements import parse_requirement_text


def parse_pyproject_file(
    path: Path,
    *,
    project_id: str = "manifest",
    project_name: str | None = None,
) -> ParseResult:
    """Read and parse a pyproject.toml file, retaining all diagnostics."""
    source_file = path.name or "pyproject.toml"
    resolved_project_name = project_name or path.stem or "Manifest"
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as error:
        return build_parse_result(
            project_id=project_id,
            project_name=resolved_project_name,
            source_file=source_file,
            dependencies=[],
            unsupported_entries=[],
            errors=[f"Could not read {source_file}: {error}"],
        )
    return parse_pyproject_text(
        text,
        source_file=source_file,
        project_id=project_id,
        project_name=resolved_project_name,
    )


def parse_pyproject(path: Path) -> list[Dependency]:
    """Return dependencies only; use parse_pyproject_file to inspect diagnostics."""
    result = parse_pyproject_file(path)
    profile = result.project_profile
    return profile.dependencies if profile is not None else []


def parse_pyproject_text(
    text: str,
    *,
    source_file: str = "pyproject.toml",
    project_id: str = "manifest",
    project_name: str = "Manifest",
) -> ParseResult:
    """Parse PEP 621 dependencies without importing or executing project code."""
    try:
        document: dict[str, Any] = tomllib.loads(text)
    except tomllib.TOMLDecodeError as error:
        return build_parse_result(
            project_id=project_id,
            project_name=project_name,
            source_file=source_file,
            dependencies=[],
            unsupported_entries=[],
            errors=[f"Invalid pyproject.toml: {error}"],
        )

    dependencies: list[Dependency] = []
    unsupported_entries: list[UnsupportedManifestEntry] = []
    raw_project = document.get("project")
    if raw_project is None:
        unsupported_entries.append(
            UnsupportedManifestEntry(
                source_file=source_file,
                raw_manifest_entry="[project]",
                reason="Missing [project] table; dependency declarations cannot be determined.",
            )
        )
        project: dict[str, Any] = {}
    elif not isinstance(raw_project, dict):
        unsupported_entries.append(
            UnsupportedManifestEntry(
                source_file=source_file,
                raw_manifest_entry=f"project = {raw_project!r}",
                reason="[project] must be a TOML table.",
            )
        )
        project = {}
    else:
        project = raw_project

    def parse_group(values: object, group_name: str) -> None:
        if not isinstance(values, list):
            unsupported_entries.append(
                UnsupportedManifestEntry(
                    source_file=source_file,
                    raw_manifest_entry=str(values),
                    reason=f"{group_name} must be an array of PEP 508 requirement strings.",
                )
            )
            return
        for value in values:
            if not isinstance(value, str):
                unsupported_entries.append(
                    UnsupportedManifestEntry(
                        source_file=source_file,
                        raw_manifest_entry=str(value),
                        reason="Dependency declaration must be a PEP 508 string.",
                    )
                )
                continue
            try:
                dependency = parse_requirement_text(value, source_file=source_file)
            except (InvalidRequirement, ValueError) as error:
                unsupported_entries.append(
                    UnsupportedManifestEntry(
                        source_file=source_file,
                        raw_manifest_entry=value,
                        reason=f"Unsupported PEP 508 dependency: {error}",
                    )
                )
                continue
            if group_name != "dependencies":
                dependency = dependency.model_copy(
                    update={
                        "additional_metadata": {
                            **dependency.additional_metadata,
                            "dependency_group": group_name,
                        }
                    }
                )
            dependencies.append(dependency)

    raw_dynamic = project.get("dynamic", [])
    if not isinstance(raw_dynamic, list):
        unsupported_entries.append(
            UnsupportedManifestEntry(
                source_file=source_file,
                raw_manifest_entry=f"dynamic = {raw_dynamic!r}",
                reason="[project].dynamic must be an array of field names.",
            )
        )
    else:
        for field_name in raw_dynamic:
            if not isinstance(field_name, str):
                unsupported_entries.append(
                    UnsupportedManifestEntry(
                        source_file=source_file,
                        raw_manifest_entry=f"dynamic = {raw_dynamic!r}",
                        reason="Dynamic project field names must be strings.",
                    )
                )
            elif field_name in {"dependencies", "optional-dependencies"}:
                unsupported_entries.append(
                    UnsupportedManifestEntry(
                        source_file=source_file,
                        raw_manifest_entry=f"dynamic = {raw_dynamic!r}",
                        reason=(
                            f"Dynamic {field_name} declarations cannot be "
                            "resolved from pyproject.toml alone."
                        ),
                    )
                )

    raw_dependencies = project.get("dependencies", [])
    if "dependencies" in project:
        parse_group(raw_dependencies, "dependencies")
    optional_dependencies = project.get("optional-dependencies", {})
    if isinstance(optional_dependencies, dict):
        for group_name, values in optional_dependencies.items():
            parse_group(values, f"optional:{group_name}")
    elif "optional-dependencies" in project:
        parse_group(optional_dependencies, "optional-dependencies")

    tool = document.get("tool", {})
    poetry = tool.get("poetry", {}) if isinstance(tool, dict) else {}
    if isinstance(poetry, dict):
        poetry_dependencies = poetry.get("dependencies", {})
        if "dependencies" in poetry and not isinstance(poetry_dependencies, dict):
            unsupported_entries.append(
                UnsupportedManifestEntry(
                    source_file=source_file,
                    raw_manifest_entry=f"dependencies = {poetry_dependencies!r}",
                    reason="Poetry dependencies must be a table and are not parsed by the PEP 621 parser.",
                )
            )
        elif isinstance(poetry_dependencies, dict):
            for name, value in poetry_dependencies.items():
                if name.lower() == "python":
                    unsupported_entries.append(
                        UnsupportedManifestEntry(
                            source_file=source_file,
                            raw_manifest_entry=f"python = {value!r}",
                            reason="Poetry Python constraints are not translated by the PEP 621 parser.",
                        )
                    )
                else:
                    unsupported_entries.append(
                        UnsupportedManifestEntry(
                            source_file=source_file,
                            raw_manifest_entry=f"{name} = {value!r}",
                            reason="Poetry dependency declarations are not yet supported; PEP 621 arrays are parsed.",
                        )
                    )
        groups = poetry.get("group", {})
        if "group" in poetry and not isinstance(groups, dict):
            unsupported_entries.append(
                UnsupportedManifestEntry(
                    source_file=source_file,
                    raw_manifest_entry=f"group = {groups!r}",
                    reason="Poetry dependency groups must be a table and are not parsed by the PEP 621 parser.",
                )
            )
        elif isinstance(groups, dict):
            for group_name, group in groups.items():
                if not isinstance(group, dict):
                    unsupported_entries.append(
                        UnsupportedManifestEntry(
                            source_file=source_file,
                            raw_manifest_entry=f"{group_name} = {group!r}",
                            reason=f"Poetry dependency group {group_name!r} must be a table.",
                        )
                    )
                    continue
                group_dependencies = group.get("dependencies", {})
                if "dependencies" in group and not isinstance(group_dependencies, dict):
                    unsupported_entries.append(
                        UnsupportedManifestEntry(
                            source_file=source_file,
                            raw_manifest_entry=f"{group_name}.dependencies = {group_dependencies!r}",
                            reason=f"Poetry dependency group {group_name!r} dependencies must be a table.",
                        )
                    )
                elif isinstance(group_dependencies, dict):
                    for name, value in group_dependencies.items():
                        unsupported_entries.append(
                            UnsupportedManifestEntry(
                                source_file=source_file,
                                raw_manifest_entry=f"{name} = {value!r}",
                                reason=f"Poetry dependency group {group_name!r} is not yet supported.",
                            )
                        )

    raw_python_requirement = project.get("requires-python")
    if "requires-python" in project and not isinstance(raw_python_requirement, str):
        unsupported_entries.append(
            UnsupportedManifestEntry(
                source_file=source_file,
                raw_manifest_entry=f"requires-python = {raw_python_requirement!r}",
                reason="[project].requires-python must be a string.",
            )
        )

    return build_parse_result(
        project_id=project_id,
        project_name=project_name,
        source_file=source_file,
        dependencies=dependencies,
        unsupported_entries=unsupported_entries,
        python_requirement=(
            raw_python_requirement
            if isinstance(raw_python_requirement, str)
            else None
        ),
    )

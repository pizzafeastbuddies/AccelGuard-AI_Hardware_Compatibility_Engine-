"""Static parser for Conda environment YAML manifest text."""

import re
from pathlib import Path

import yaml
from packaging.requirements import InvalidRequirement
from packaging.specifiers import InvalidSpecifier, SpecifierSet

from accelguard.models.dependency import Dependency
from accelguard.models.enums import DependencySourceType, PackageManager
from accelguard.models.parse_metadata import UnsupportedManifestEntry
from accelguard.models.result import ParseResult
from accelguard.parsers.common import build_parse_result
from accelguard.parsers.normalizer import normalize_dependency
from accelguard.parsers.requirements import parse_pip_requirement_entry


def parse_environment_yml(path: Path) -> list[Dependency]:
    """Read and parse an environment YAML file using safe YAML loading."""
    result = parse_environment_yml_text(
        path.read_text(encoding="utf-8"),
        source_file=path.name or "environment.yml",
        project_id="manifest",
        project_name=path.stem or "Manifest",
    )
    profile = result.project_profile
    return profile.dependencies if profile is not None else []


def _parse_conda_entry(raw_entry: str, source_file: str) -> tuple[Dependency, str | None]:
    match = re.fullmatch(r"([A-Za-z0-9][A-Za-z0-9_.-]*)(.*)", raw_entry.strip())
    if not match:
        raise ValueError("Unsupported Conda dependency syntax.")

    name, constraint = match.groups()
    constraint = constraint.strip()
    version_specifier: str | None = None
    metadata: dict[str, str] = {}
    if constraint:
        if constraint.startswith("=") and not constraint.startswith(("==", ">=", "<=", "!=", "~=")):
            version_parts = constraint[1:].split("=", maxsplit=1)
            version = version_parts[0].strip()
            build = version_parts[1].strip() if len(version_parts) == 2 else ""
            if not version:
                raise ValueError("Conda version pin is empty.")
            fuzzy_version = version if version.endswith("*") else f"{version}.*"
            version_specifier = f"=={fuzzy_version}"
            try:
                SpecifierSet(version_specifier)
            except InvalidSpecifier as error:
                raise ValueError("Unsupported Conda version constraint.") from error
            if build:
                metadata["conda_build"] = build
        else:
            try:
                version_specifier = str(SpecifierSet(constraint))
            except InvalidSpecifier as error:
                raise ValueError("Unsupported Conda version constraint.") from error

    dependency = Dependency(
        normalized_name=name,
        original_name=name,
        package_manager=PackageManager.CONDA,
        version_specifier=version_specifier,
        source_file=source_file,
        raw_manifest_entry=raw_entry,
        source_type=DependencySourceType.REGISTRY,
        additional_metadata=metadata,
    )
    return normalize_dependency(dependency), (
        version_specifier if name.lower() == "python" else None
    )


def parse_environment_yml_text(
    text: str,
    *,
    source_file: str = "environment.yml",
    project_id: str = "manifest",
    project_name: str = "Manifest",
) -> ParseResult:
    """Parse Conda and nested pip declarations without resolving an environment."""
    try:
        document = yaml.safe_load(text)
    except yaml.YAMLError as error:
        return build_parse_result(
            project_id=project_id,
            project_name=project_name,
            source_file=source_file,
            dependencies=[],
            unsupported_entries=[],
            errors=[f"Invalid environment YAML: {error}"],
        )

    if not isinstance(document, dict) or not isinstance(document.get("dependencies"), list):
        return build_parse_result(
            project_id=project_id,
            project_name=project_name,
            source_file=source_file,
            dependencies=[],
            unsupported_entries=[],
            errors=["environment.yml must contain a dependencies list."],
        )

    dependencies: list[Dependency] = []
    unsupported_entries: list[UnsupportedManifestEntry] = []
    python_requirement: str | None = None

    def retain_conda_entry(raw_entry: object, line_number: int | None = None) -> None:
        nonlocal python_requirement
        if not isinstance(raw_entry, str):
            unsupported_entries.append(
                UnsupportedManifestEntry(
                    source_file=source_file,
                    raw_manifest_entry=str(raw_entry),
                    reason="Conda dependency entry must be a string.",
                    line_number=line_number,
                )
            )
            return
        try:
            dependency, python_specifier = _parse_conda_entry(raw_entry, source_file)
        except ValueError as error:
            unsupported_entries.append(
                UnsupportedManifestEntry(
                    source_file=source_file,
                    raw_manifest_entry=raw_entry,
                    reason=str(error),
                    line_number=line_number,
                )
            )
            return
        dependencies.append(dependency)
        if python_specifier is not None:
            python_requirement = python_specifier

    for item in document["dependencies"]:
        if isinstance(item, str):
            retain_conda_entry(item)
            continue
        if isinstance(item, dict) and "pip" in item:
            pip_entries = item["pip"]
            if not isinstance(pip_entries, list):
                unsupported_entries.append(
                    UnsupportedManifestEntry(
                        source_file=source_file,
                        raw_manifest_entry=f"pip: {pip_entries}",
                        reason="Nested pip dependencies must be a list.",
                    )
                )
                pip_entries = []
            for pip_entry in pip_entries:
                if not isinstance(pip_entry, str):
                    unsupported_entries.append(
                        UnsupportedManifestEntry(
                            source_file=source_file,
                            raw_manifest_entry=str(pip_entry),
                            reason="Nested pip dependency entry must be a string.",
                        )
                    )
                    continue
                try:
                    dependencies.append(
                        parse_pip_requirement_entry(pip_entry, source_file=source_file)
                    )
                except InvalidRequirement as error:
                    unsupported_entries.append(
                        UnsupportedManifestEntry(
                            source_file=source_file,
                            raw_manifest_entry=pip_entry,
                            reason=f"Unsupported pip requirement syntax: {error}",
                        )
                    )
                except ValueError as error:
                    unsupported_entries.append(
                        UnsupportedManifestEntry(
                            source_file=source_file,
                            raw_manifest_entry=pip_entry,
                            reason=str(error),
                        )
                    )
            for key, value in item.items():
                if key != "pip":
                    unsupported_entries.append(
                        UnsupportedManifestEntry(
                            source_file=source_file,
                            raw_manifest_entry=f"{key}: {value}",
                            reason="Unsupported environment.yml pip declaration option.",
                        )
                    )
            continue
        unsupported_entries.append(
            UnsupportedManifestEntry(
                source_file=source_file,
                raw_manifest_entry=str(item),
                reason="Unsupported environment.yml dependency entry.",
            )
        )

    return build_parse_result(
        project_id=project_id,
        project_name=project_name,
        source_file=source_file,
        dependencies=dependencies,
        unsupported_entries=unsupported_entries,
        python_requirement=python_requirement,
    )

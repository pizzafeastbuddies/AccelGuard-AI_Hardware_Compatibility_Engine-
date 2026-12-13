"""Static manifest parsing tests; no project code or remote files are executed."""

from accelguard.models.enums import PackageManager, ParseStatus
from accelguard.models.parse_metadata import UnsupportedManifestEntry
from accelguard.parsers.common import build_parse_result
from accelguard.parsers.environment_yml import parse_environment_yml_text
from accelguard.parsers.pyproject import parse_pyproject_file, parse_pyproject_text
from accelguard.parsers.requirements import parse_requirement_text, parse_requirements_text


def test_result_builder_preserves_partial_data_and_diagnostics() -> None:
    dependency = parse_requirement_text("torch>=2", source_file="requirements.txt")
    unsupported = UnsupportedManifestEntry(
        source_file="requirements.txt",
        raw_manifest_entry="--some-option",
        reason="Unsupported option.",
    )

    result = build_parse_result(
        project_id="project-1",
        project_name="Example",
        source_file="requirements.txt",
        dependencies=[dependency],
        unsupported_entries=[unsupported],
        warnings=["A recoverable warning."],
        errors=["A recoverable parse error."],
    )

    assert result.status is ParseStatus.PARTIAL
    assert result.project_profile is not None
    assert result.project_profile.dependencies == [dependency]
    assert result.errors == ["A recoverable parse error."]
    assert result.warnings == [
        "A recoverable warning.",
        "requirements.txt:?: '--some-option' (Unsupported option.)",
    ]
    assert result.project_profile.errors == result.errors
    assert result.project_profile.warnings == result.warnings
    assert result.unsupported_entries == [unsupported]
    assert result.unsupported_count == 1


def test_requirements_text_preserves_dependency_evidence_and_rejects_includes() -> None:
    result = parse_requirements_text(
        "Torch[vision]==2.5.0 ; python_version >= '3.11'\n-r private.txt\nbad !!! requirement\n",
        project_id="project-1",
        project_name="Example",
    )

    assert result.status is ParseStatus.PARTIAL
    assert result.project_profile is not None
    assert len(result.project_profile.dependencies) == 1
    dependency = result.project_profile.dependencies[0]
    assert dependency.normalized_name == "torch"
    assert dependency.original_name == "Torch"
    assert dependency.package_manager is PackageManager.PIP
    assert dependency.version_specifier == "==2.5.0"
    assert dependency.extras == ["vision"]
    assert dependency.environment_marker == 'python_version >= "3.11"'
    assert dependency.raw_manifest_entry.startswith("Torch[vision]==2.5.0")
    assert result.unsupported_count == 2
    assert "private.txt" in result.unsupported_entries[0].raw_manifest_entry


def test_requirements_with_only_unsupported_entries_fail() -> None:
    result = parse_requirements_text("-r private.txt\n--unknown-option value\n")

    assert result.status is ParseStatus.FAILED
    assert result.project_profile is not None
    assert result.project_profile.dependencies == []
    assert result.unsupported_count == 2
    assert result.warnings


def test_requirements_preserve_hashes_and_cuda_rocm_local_versions() -> None:
    sha256 = "a" * 64
    sha384 = "b" * 96
    result = parse_requirements_text(
        f"torch==2.5.0+cu121 \\\n  --hash=sha256:{sha256}\n"
        f"pytorch-rocm==2.5.1+rocm6.2.4 --hash sha384:{sha384}\n"
    )

    assert result.status is ParseStatus.SUCCESS
    assert result.project_profile is not None
    torch, rocm = result.project_profile.dependencies
    assert torch.version_specifier == "==2.5.0+cu121"
    assert torch.additional_metadata["hashes"] == f"sha256:{sha256}"
    assert "--hash=sha256:" in torch.raw_manifest_entry
    assert rocm.version_specifier == "==2.5.1+rocm6.2.4"
    assert rocm.additional_metadata["hashes"] == f"sha384:{sha384}"


def test_requirements_support_named_editable_and_direct_references_only() -> None:
    result = parse_requirements_text(
        "torch @ https://example.invalid/torch.whl\n"
        "-e git+https://example.invalid/team/package.git@main#egg=editable-package\n"
        "-e ../local-project\n"
        "bad-package==1 --hash=md5:abcdef\n"
    )

    assert result.status is ParseStatus.PARTIAL
    assert result.project_profile is not None
    direct, editable = result.project_profile.dependencies
    assert direct.normalized_name == "torch"
    assert direct.additional_metadata["url"] == "https://example.invalid/torch.whl"
    assert editable.normalized_name == "editable-package"
    assert editable.additional_metadata["editable"] is True
    assert editable.source_type.value == "git"
    assert result.unsupported_count == 2
    assert any("local-project" in entry.raw_manifest_entry for entry in result.unsupported_entries)
    assert any("SHA-256" in entry.reason for entry in result.unsupported_entries)


def test_environment_yaml_parses_conda_and_nested_pip_declarations() -> None:
    result = parse_environment_yml_text(
        """
name: ai
dependencies:
  - python=3.11
  - numpy=1.26=py311_0
  - pip:
      - torch==2.5.0
      - -e ../local-project
""",
        project_id="project-2",
        project_name="Environment",
    )

    assert result.status is ParseStatus.PARTIAL
    assert result.project_profile is not None
    profile = result.project_profile
    assert profile.python_requirement == "==3.11.*"
    assert [dependency.normalized_name for dependency in profile.dependencies] == [
        "python",
        "numpy",
        "torch",
    ]
    assert profile.dependencies[0].package_manager is PackageManager.CONDA
    assert profile.dependencies[0].version_specifier == "==3.11.*"
    assert profile.dependencies[1].additional_metadata["conda_build"] == "py311_0"
    assert profile.dependencies[1].version_specifier == "==1.26.*"
    assert profile.dependencies[2].package_manager is PackageManager.PIP
    assert result.unsupported_count == 1


def test_environment_yaml_parses_nested_pip_with_sibling_keys() -> None:
    result = parse_environment_yml_text(
        """
dependencies:
  - python=3.11
  - pip:
      - torch==2.5.0+cu121
      - -e git+https://example.invalid/team/package.git@main#egg=editable-package
    custom-installer:
      - unsupported-entry
"""
    )

    assert result.status is ParseStatus.PARTIAL
    assert result.project_profile is not None
    profile = result.project_profile
    assert profile.python_requirement == "==3.11.*"
    assert [dependency.normalized_name for dependency in profile.dependencies] == [
        "python",
        "torch",
        "editable-package",
    ]
    assert profile.dependencies[1].version_specifier == "==2.5.0+cu121"
    assert profile.dependencies[2].additional_metadata["editable"] is True
    assert result.unsupported_count == 1
    assert "custom-installer" in result.unsupported_entries[0].raw_manifest_entry


def test_invalid_environment_yaml_fails_without_executing_yaml_tags() -> None:
    result = parse_environment_yml_text(
        "dependencies:\n  - !!python/object/apply:os.system ['echo unsafe']\n",
    )

    assert result.status is ParseStatus.FAILED
    assert result.project_profile is not None
    assert result.project_profile.dependencies == []
    assert result.errors


def test_pyproject_pep621_dependencies_are_parsed_as_manifest_data() -> None:
    result = parse_pyproject_text(
        """
[project]
name = "example"
requires-python = ">=3.11"
dependencies = ["torch>=2.0"]

[project.optional-dependencies]
dev = ["pytest>=8"]
""",
        project_id="project-3",
        project_name="Example",
    )

    assert result.status is ParseStatus.SUCCESS
    assert result.project_profile is not None
    assert result.project_profile.python_requirement == ">=3.11"
    assert [dependency.normalized_name for dependency in result.project_profile.dependencies] == [
        "torch",
        "pytest",
    ]
    assert result.project_profile.dependencies[1].additional_metadata["dependency_group"] == "optional:dev"


def test_non_string_requires_python_is_preserved_as_unsupported() -> None:
    result = parse_pyproject_text(
        """
[project]
name = "invalid-python-requirement"
requires-python = 311
dependencies = ["torch>=2"]
"""
    )

    assert result.status is ParseStatus.PARTIAL
    assert result.project_profile is not None
    assert [dependency.normalized_name for dependency in result.project_profile.dependencies] == [
        "torch"
    ]
    assert result.unsupported_count == 1
    assert "requires-python = 311" in result.unsupported_entries[0].raw_manifest_entry


def test_pyproject_with_no_dependencies_is_a_successful_empty_manifest() -> None:
    result = parse_pyproject_text('[project]\nname = "empty-project"\n')

    assert result.status is ParseStatus.SUCCESS
    assert result.project_profile is not None
    assert result.project_profile.dependencies == []


def test_pyproject_without_project_section_fails_as_unsupported() -> None:
    result = parse_pyproject_text('[tool.ruff]\nline-length = 88\n')

    assert result.status is ParseStatus.FAILED
    assert result.unsupported_count == 1
    assert "[project]" in result.unsupported_entries[0].raw_manifest_entry


def test_pyproject_with_invalid_project_type_fails_as_unsupported() -> None:
    result = parse_pyproject_text('project = "not-a-table"\n')

    assert result.status is ParseStatus.FAILED
    assert result.unsupported_count == 1
    assert "must be a TOML table" in result.unsupported_entries[0].reason


def test_pyproject_dynamic_dependencies_are_not_reported_as_success() -> None:
    result = parse_pyproject_text(
        '[project]\nname = "dynamic-project"\ndynamic = ["dependencies"]\n'
    )

    assert result.status is ParseStatus.FAILED
    assert result.unsupported_count == 1
    assert "cannot be resolved" in result.unsupported_entries[0].reason


def test_invalid_pyproject_toml_fails_with_error() -> None:
    result = parse_pyproject_text("[project\nname = ")

    assert result.status is ParseStatus.FAILED
    assert result.errors
    assert result.project_profile is not None


def test_mixed_valid_and_unsupported_pyproject_dependencies_are_partial() -> None:
    result = parse_pyproject_text(
        '[project]\nname = "mixed-project"\ndependencies = ["torch>=2", "not a valid requirement"]\n',
    )

    assert result.status is ParseStatus.PARTIAL
    assert result.project_profile is not None
    assert [dependency.normalized_name for dependency in result.project_profile.dependencies] == [
        "torch"
    ]
    assert result.unsupported_count == 1
    assert "not a valid requirement" in result.unsupported_entries[0].raw_manifest_entry


def test_poetry_dependencies_are_reported_unsupported_instead_of_ignored() -> None:
    result = parse_pyproject_text(
        """
[project]
name = "poetry-project"

[tool.poetry.dependencies]
python = "^3.11"
torch = "^2.5"
""",
    )

    assert result.status is ParseStatus.FAILED
    assert result.unsupported_count == 2
    assert any("torch" in entry.raw_manifest_entry for entry in result.unsupported_entries)


def test_pep621_dependencies_and_poetry_declarations_are_partial() -> None:
    result = parse_pyproject_text(
        """
[project]
name = "mixed-format-project"
dependencies = ["torch>=2"]

[tool.poetry.dependencies]
python = "^3.11"
torch = "^2.5"
"""
    )

    assert result.status is ParseStatus.PARTIAL
    assert result.project_profile is not None
    assert [dependency.normalized_name for dependency in result.project_profile.dependencies] == [
        "torch"
    ]
    assert result.unsupported_count == 2
    assert any("python" in entry.raw_manifest_entry for entry in result.unsupported_entries)
    assert any("torch" in entry.raw_manifest_entry for entry in result.unsupported_entries)


def test_malformed_poetry_dependencies_are_retained_as_unsupported() -> None:
    result = parse_pyproject_text(
        """
[project]
name = "poetry-project"

[tool.poetry]
dependencies = ["torch"]
"""
    )

    assert result.status is ParseStatus.FAILED
    assert result.unsupported_count == 1
    assert "torch" in result.unsupported_entries[0].raw_manifest_entry


def test_parse_pyproject_file_retains_read_and_decode_errors(tmp_path) -> None:
    valid = tmp_path / "pyproject.toml"
    valid.write_text('[project]\nname = "file-project"\ndependencies = ["torch>=2"]\n')
    parsed = parse_pyproject_file(valid)
    assert parsed.status is ParseStatus.SUCCESS
    assert parsed.project_profile is not None
    assert [dependency.normalized_name for dependency in parsed.project_profile.dependencies] == [
        "torch"
    ]

    missing = parse_pyproject_file(tmp_path / "missing.toml")
    assert missing.status is ParseStatus.FAILED
    assert "Could not read" in missing.errors[0]

    invalid_encoding = tmp_path / "invalid-encoding.toml"
    invalid_encoding.write_bytes(b"\xff")
    decoded = parse_pyproject_file(invalid_encoding)
    assert decoded.status is ParseStatus.FAILED
    assert "Could not read" in decoded.errors[0]

from pathlib import Path

from accelguard.models.enums import ParseStatus
from accelguard.parsers import parse_manifest_text, parse_project, parse_pyproject_text


def test_pyproject_pep621_dependencies_are_normalized_with_source_provenance() -> None:
    result = parse_pyproject_text(
        """
[project]
name = "example"
requires-python = ">=3.11"
dependencies = ["torch==2.5.0", "numpy>=1.26"]

[project.optional-dependencies]
dev = ["pytest>=8"]
""",
        source_file="configs/pyproject.toml",
        project_id="example",
        project_name="Example",
    )

    assert result.status is ParseStatus.SUCCESS
    assert result.project_profile is not None
    assert result.project_profile.source_manifests == ["configs/pyproject.toml"]
    assert result.project_profile.python_requirement == ">=3.11"
    assert [dependency.normalized_name for dependency in result.project_profile.dependencies] == [
        "torch",
        "numpy",
        "pytest",
    ]
    assert result.project_profile.dependencies[0].source_file == "configs/pyproject.toml"
    assert result.project_profile.dependencies[-1].additional_metadata["dependency_group"] == "optional:dev"


def test_inline_manifest_dispatch_preserves_source_file_for_all_supported_types() -> None:
    cases = (
        ("requirements.txt", "torch==2.5.0\n"),
        ("environment.yml", "dependencies:\n  - pip:\n      - torch==2.5.0\n"),
        ("pyproject.toml", '[project]\ndependencies = ["torch==2.5.0"]\n'),
    )

    for manifest_type, text in cases:
        source_file = f"nested/{manifest_type}"
        result = parse_manifest_text(
            text,
            manifest_type,
            project_id="example",
            project_name="Example",
            source_file=source_file,
        )

        assert result.status is ParseStatus.SUCCESS
        assert result.project_profile is not None
        assert result.project_profile.source_manifests == [source_file]
        assert result.project_profile.dependencies[0].source_file == source_file


def test_project_scan_detects_pyproject_but_not_constraints(tmp_path: Path) -> None:
    (tmp_path / "pyproject.toml").write_text(
        '[project]\ndependencies = ["torch==2.5.0"]\n',
        encoding="utf-8",
    )
    (tmp_path / "constraints.txt").write_text("torch<3\n", encoding="utf-8")

    result = parse_project(tmp_path)

    assert result.status is ParseStatus.SUCCESS
    assert result.project_profile is not None
    assert result.project_profile.source_manifests == ["pyproject.toml"]
    assert [dependency.normalized_name for dependency in result.project_profile.dependencies] == [
        "torch",
    ]


def test_malformed_pyproject_is_a_failed_parse_with_diagnostic() -> None:
    result = parse_manifest_text(
        "[project\nname = 'broken'",
        "pyproject.toml",
        project_name="Broken",
    )

    assert result.status is ParseStatus.FAILED
    assert result.project_profile is None
    assert result.errors
    assert "Invalid pyproject.toml" in result.errors[0]

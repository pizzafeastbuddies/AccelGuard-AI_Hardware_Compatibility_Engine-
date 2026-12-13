"""Behaviour of the requirements.txt / environment.yml parsers and normalizer."""

import codecs
import json
from pathlib import Path

import pytest

from accelguard.models import (
    Dependency,
    DependencySourceType,
    PackageManager,
    ParseStatus,
)
from accelguard.parsers import (
    AnalysisRequestError,
    ManifestParseError,
    detect_manifest_type,
    extract_pinned_version,
    normalize_dependency,
    normalize_package_name,
    normalize_version_specifier,
    parse_analysis_request,
    parse_environment_yml,
    parse_environment_yml_text,
    parse_manifest_text,
    parse_project,
    parse_requirements,
    parse_requirements_file,
    parse_requirements_text,
    scan_project,
)
from accelguard.parsers.environment_yml import parse_conda_spec
from accelguard.parsers.normalizer import conda_version_to_pep440

SAMPLE_PROJECT = Path(__file__).resolve().parents[1] / "fixtures" / "sample_project"

EXAMPLE_REQUEST = {
    "schema_version": "1.0",
    "project": {
        "project_id": "project-001",
        "project_name": "My PyTorch Project",
        "manifest_type": "requirements.txt",
        "requirements_text": "torch==2.5.0",
    },
    "hardware": {
        "target_id": "gpu-001",
        "name": "NVIDIA GPU",
        "vendor": "NVIDIA",
        "compute_backend": "CUDA",
    },
}


def by_name(dependencies: list[Dependency]) -> dict[str, Dependency]:
    return {dependency.normalized_name: dependency for dependency in dependencies}


# -- normalizer --------------------------------------------------------------


def test_package_names_follow_each_package_managers_rules() -> None:
    assert normalize_package_name("Torch_Vision", PackageManager.PIP) == "torch-vision"
    assert normalize_package_name("zope.interface", PackageManager.PIP) == "zope-interface"
    assert normalize_package_name("Typing_Extensions", PackageManager.CONDA) == "typing_extensions"


def test_version_specifiers_are_canonical() -> None:
    assert normalize_version_specifier(">= 0.20, < 0.21", PackageManager.PIP) == "<0.21,>=0.20"
    assert normalize_version_specifier("", PackageManager.PIP) is None
    assert normalize_version_specifier(None, PackageManager.CONDA) is None
    assert normalize_version_specifier(">=1.25, <2", PackageManager.CONDA) == ">=1.25,<2"


@pytest.mark.parametrize(
    ("specifier", "manager", "expected"),
    [
        ("==2.5.0", PackageManager.PIP, "2.5.0"),
        ("===2.5.0", PackageManager.PIP, "2.5.0"),
        ("==2.5.0+rocm6.2", PackageManager.PIP, "2.5.0+rocm6.2"),
        (">=2.5", PackageManager.PIP, None),
        ("==2.*", PackageManager.PIP, None),
        ("<3,>=2", PackageManager.PIP, None),
        (None, PackageManager.PIP, None),
        ("11.8.0", PackageManager.CONDA, "11.8.0"),
        ("=1.26", PackageManager.CONDA, None),
        ("1.26.*", PackageManager.CONDA, None),
    ],
)
def test_extract_pinned_version(
    specifier: str | None, manager: PackageManager, expected: str | None
) -> None:
    assert extract_pinned_version(specifier, manager) == expected


@pytest.mark.parametrize(
    ("conda", "pep440"),
    [
        ("=3.11", "==3.11.*"),
        ("3.11.4", "==3.11.4"),
        ("3.11.*", "==3.11.*"),
        (">=3.10,<3.13", ">=3.10,<3.13"),
        ("3.10|3.11", "3.10|3.11"),
        (None, None),
    ],
)
def test_conda_versions_translate_to_pep440(conda: str | None, pep440: str | None) -> None:
    assert conda_version_to_pep440(conda) == pep440


def test_normalize_dependency_extracts_local_version_and_is_idempotent() -> None:
    raw = Dependency(
        normalized_name="Torch",
        original_name="Torch",
        package_manager=PackageManager.PIP,
        version_specifier="== 2.5.0+rocm6.2",
        source_file="requirements.txt",
        raw_manifest_entry="Torch == 2.5.0+rocm6.2",
        source_type=DependencySourceType.REGISTRY,
        extras=["CUDA_Extra"],
    )

    normalized = normalize_dependency(raw)

    assert normalized.normalized_name == "torch"
    assert normalized.original_name == "Torch"
    assert normalized.raw_manifest_entry == "Torch == 2.5.0+rocm6.2"
    assert normalized.version_specifier == "==2.5.0+rocm6.2"
    assert normalized.extras == ["cuda-extra"]
    assert normalized.additional_metadata == {
        "pinned_version": "2.5.0+rocm6.2",
        "base_version": "2.5.0",
        "local_version": "rocm6.2",
    }
    assert normalize_dependency(normalized) == normalized


# -- requirements.txt --------------------------------------------------------


def test_simple_pinned_requirement() -> None:
    output = parse_requirements_text("torch==2.5.0")

    assert output.unsupported_entries == []
    [torch] = output.dependencies
    assert torch.normalized_name == "torch"
    assert torch.package_manager is PackageManager.PIP
    assert torch.source_type is DependencySourceType.REGISTRY
    assert torch.source_file == "requirements.txt"
    assert torch.additional_metadata["pinned_version"] == "2.5.0"
    assert torch.additional_metadata["line_number"] == 1


def test_comments_continuations_and_hashes() -> None:
    text = (
        "# full-line comment\n"
        "\n"
        "numpy>=1.26  # trailing comment\n"
        "pandas==2.2.0 \\\n"
        "    --hash=sha256:aaa \\\n"
        "    --hash=sha256:bbb\n"
    )

    output = parse_requirements_text(text)

    deps = by_name(output.dependencies)
    assert set(deps) == {"numpy", "pandas"}
    assert deps["numpy"].version_specifier == ">=1.26"
    assert deps["pandas"].version_specifier == "==2.2.0"
    assert deps["pandas"].additional_metadata["hashes"] == 2
    assert deps["pandas"].additional_metadata["line_number"] == 4
    assert output.unsupported_entries == []


def test_markers_extras_and_named_urls() -> None:
    text = (
        'torchvision>=0.20 ; sys_platform == "linux"\n'
        "requests[socks,Security]~=2.31\n"
        "mypkg @ git+https://github.com/example/mypkg.git@v1\n"
    )

    deps = by_name(parse_requirements_text(text).dependencies)

    assert deps["torchvision"].environment_marker == 'sys_platform == "linux"'
    assert deps["requests"].extras == ["security", "socks"]
    assert deps["mypkg"].source_type is DependencySourceType.GIT
    assert deps["mypkg"].additional_metadata["url"].startswith("git+https://")


def test_index_options_are_attached_to_registry_dependencies_only() -> None:
    text = (
        "--index-url https://pypi.org/simple\n"
        "--extra-index-url https://download.pytorch.org/whl/rocm6.2\n"
        "torch==2.5.0+rocm6.2\n"
        "mypkg @ git+https://github.com/example/mypkg.git\n"
    )

    deps = by_name(parse_requirements_text(text).dependencies)

    assert deps["torch"].additional_metadata["index_url"] == "https://pypi.org/simple"
    assert (
        deps["torch"].additional_metadata["extra_index_urls"]
        == "https://download.pytorch.org/whl/rocm6.2"
    )
    assert deps["torch"].additional_metadata["local_version"] == "rocm6.2"
    assert "extra_index_urls" not in deps["mypkg"].additional_metadata


def test_direct_references_take_their_name_from_the_file_or_egg() -> None:
    text = (
        "./dist/thing-1.0-py3-none-any.whl\n"
        "https://example.com/flash_attn-2.6.3-cp311-cp311-linux_x86_64.whl\n"
        "-e git+https://github.com/example/other.git#egg=other_pkg\n"
    )

    deps = by_name(parse_requirements_text(text).dependencies)

    assert deps["thing"].source_type is DependencySourceType.LOCAL
    assert deps["thing"].version_specifier == "==1.0"
    assert deps["flash-attn"].source_type is DependencySourceType.OTHER
    assert deps["flash-attn"].version_specifier == "==2.6.3"
    assert deps["other-pkg"].source_type is DependencySourceType.GIT
    assert deps["other-pkg"].additional_metadata["editable"] is True


@pytest.mark.parametrize(
    ("line", "reason"),
    [
        ("-e .", "does not name its package"),
        ("not a valid ==== line", "Invalid requirement"),
        ("--weird-option foo", "not supported"),
        ("-r other.txt", "without a project directory"),
        ("-r https://example.com/reqs.txt", "Remote requirement files"),
    ],
)
def test_unsupported_lines_are_retained_with_a_reason(line: str, reason: str) -> None:
    output = parse_requirements_text(f"numpy\n{line}\n")

    assert [d.normalized_name for d in output.dependencies] == ["numpy"]
    [entry] = output.unsupported_entries
    assert entry.raw_manifest_entry == line
    assert entry.line_number == 2
    assert reason in entry.reason


def test_constraint_files_produce_a_warning_not_an_entry() -> None:
    output = parse_requirements_text("-c constraints.txt\nnumpy\n")

    assert output.unsupported_entries == []
    assert any("constraints.txt" in warning for warning in output.warnings)


def test_includes_are_followed_inside_the_project_only(tmp_path: Path) -> None:
    root = tmp_path / "project"
    (root / "requirements").mkdir(parents=True)
    (root / "requirements" / "base.txt").write_text(
        "numpy\n-r ../requirements.txt\n", encoding="utf-8"
    )
    (tmp_path / "outside.txt").write_text("evil\n", encoding="utf-8")
    (root / "requirements.txt").write_text(
        "-r requirements/base.txt\n-r ../outside.txt\ntorch\n", encoding="utf-8"
    )

    output = parse_requirements_file(root / "requirements.txt")

    assert sorted(d.normalized_name for d in output.dependencies) == ["numpy", "torch"]
    assert output.included_files == ["requirements/base.txt"]
    numpy = by_name(output.dependencies)["numpy"]
    assert numpy.source_file == "requirements/base.txt"
    [outside] = output.unsupported_entries
    assert "outside the project directory" in outside.reason


def test_utf16_files_from_powershell_are_decoded(tmp_path: Path) -> None:
    path = tmp_path / "requirements.txt"
    path.write_bytes(codecs.BOM_UTF16_LE + "pandas==2.2.0\r\n".encode("utf-16-le"))

    [pandas] = parse_requirements(path)

    assert pandas.normalized_name == "pandas"
    assert pandas.version_specifier == "==2.2.0"


def test_parse_requirements_raises_when_the_file_is_missing(tmp_path: Path) -> None:
    with pytest.raises(ManifestParseError):
        parse_requirements(tmp_path / "missing.txt")


# -- environment.yml ---------------------------------------------------------


@pytest.mark.parametrize(
    ("spec", "channel", "name", "version", "build"),
    [
        ("numpy", None, "numpy", None, None),
        ("python=3.11", None, "python", "=3.11", None),
        ("numpy >=1.25,<2", None, "numpy", ">=1.25,<2", None),
        ("numpy==1.26.4", None, "numpy", "==1.26.4", None),
        ("cudatoolkit 11.8.0 h6a678d5_0", None, "cudatoolkit", "11.8.0", "h6a678d5_0"),
        (
            "pytorch::pytorch=2.5.0=py3.11_cuda12.1*",
            "pytorch",
            "pytorch",
            "=2.5.0",
            "py3.11_cuda12.1*",
        ),
    ],
)
def test_conda_match_specs(
    spec: str,
    channel: str | None,
    name: str,
    version: str | None,
    build: str | None,
) -> None:
    parsed = parse_conda_spec(spec)

    assert not isinstance(parsed, str)
    assert (parsed.channel, parsed.name, parsed.version, parsed.build) == (
        channel,
        name,
        version,
        build,
    )


@pytest.mark.parametrize("spec", ["scipy[version='>=1.0']", "numpy@1.0", "a b c d"])
def test_unrecognized_conda_specs_return_a_reason(spec: str) -> None:
    assert isinstance(parse_conda_spec(spec), str)


def test_environment_yml_conda_and_pip_sections() -> None:
    text = (
        "name: demo\n"
        "channels:\n"
        "  - conda-forge\n"
        "dependencies:\n"
        "  - python=3.11\n"
        "  - numpy>=1.26\n"
        "  - pip\n"
        "  - pip:\n"
        "      - transformers==4.46.0\n"
    )

    output = parse_environment_yml_text(text)

    deps = {(d.package_manager, d.normalized_name): d for d in output.dependencies}
    assert output.environment_name == "demo"
    assert output.python_requirement == "==3.11.*"
    numpy = deps[(PackageManager.CONDA, "numpy")]
    assert numpy.additional_metadata["line_number"] == 6
    assert numpy.additional_metadata["environment_channels"] == "conda-forge"
    transformers = deps[(PackageManager.PIP, "transformers")]
    assert transformers.additional_metadata["section"] == "pip"
    assert transformers.additional_metadata["line_number"] == 9
    assert output.unsupported_entries == []


@pytest.mark.parametrize(
    "text",
    ["dependencies: [", "- just\n- a list\n", "dependencies: not-a-list\n"],
)
def test_malformed_environment_yml_is_fatal(text: str) -> None:
    output = parse_environment_yml_text(text)

    assert output.fatal
    assert output.errors


def test_parse_environment_yml_raises_on_invalid_yaml(tmp_path: Path) -> None:
    path = tmp_path / "environment.yml"
    path.write_text("dependencies: [", encoding="utf-8")

    with pytest.raises(ManifestParseError):
        parse_environment_yml(path)


# -- project scanning and ParseResult ----------------------------------------


@pytest.mark.parametrize(
    ("filename", "expected"),
    [
        ("requirements.txt", "requirements.txt"),
        ("requirements-dev.txt", "requirements.txt"),
        ("requirements/base.txt", "requirements.txt"),
        ("environment.yaml", "environment.yml"),
        ("pyproject.toml", "pyproject.toml"),
        ("setup.py", None),
        ("notes.txt", None),
    ],
)
def test_detect_manifest_type(filename: str, expected: str | None) -> None:
    assert detect_manifest_type(filename) == expected


@pytest.mark.parametrize(
    "filename",
    [
        "constraints.txt",
        "constraint.txt",
        "constraints-dev.txt",
        "constraint_linux.txt",
        "pinned.txt",
        "requirements/constraints.txt",
    ],
)
def test_constraint_filenames_are_not_detected_as_manifests(filename: str) -> None:
    assert detect_manifest_type(filename) is None


def test_scan_project_finds_manifests_without_recursing() -> None:
    found = [p.relative_to(SAMPLE_PROJECT).as_posix() for p in scan_project(SAMPLE_PROJECT)]

    assert found == ["environment.yml", "requirements.txt", "requirements/base.txt"]


def test_scan_project_excludes_symlinks_outside_root(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = tmp_path / "project"
    root.mkdir()
    outside = tmp_path / "outside.txt"
    outside.write_text("evil==1.0\n", encoding="utf-8")
    link = root / "requirements.txt"
    link.touch()

    original_resolve = Path.resolve

    def resolved_path(path: Path, strict: bool = False) -> Path:
        if path == link:
            return outside.resolve(strict=False)
        return original_resolve(path, strict=strict)

    monkeypatch.setattr(Path, "resolve", resolved_path)

    assert scan_project(root) == []


def test_parse_project_deduplicates_shared_includes(tmp_path: Path) -> None:
    root = tmp_path / "project"
    (root / "requirements").mkdir(parents=True)
    (root / "requirements" / "base.txt").write_text(
        "numpy==1.26\n???\n", encoding="utf-8"
    )
    (root / "requirements.txt").write_text(
        "-r requirements/base.txt\n", encoding="utf-8"
    )
    (root / "requirements-dev.txt").write_text(
        "-r requirements/base.txt\n", encoding="utf-8"
    )

    result = parse_project(root)

    profile = result.project_profile
    assert profile is not None
    assert [d.normalized_name for d in profile.dependencies] == ["numpy"]
    assert profile.dependencies[0].source_file == "requirements/base.txt"
    assert len(result.unsupported_entries) == 1
    assert result.unsupported_entries[0].source_file == "requirements/base.txt"


def test_project_name_precedence(tmp_path: Path) -> None:
    root = tmp_path / "folder-name"
    root.mkdir()
    (root / "environment.yml").write_text(
        "name: environment-name\ndependencies:\n  - numpy\n",
        encoding="utf-8",
    )

    environment_named = parse_project(root)
    explicit_named = parse_project(root, project_name="explicit-name")

    assert environment_named.project_profile is not None
    assert environment_named.project_profile.project_name == "folder-name"
    assert explicit_named.project_profile is not None
    assert explicit_named.project_profile.project_name == "explicit-name"


def test_parse_sample_project() -> None:
    result = parse_project(SAMPLE_PROJECT)
    profile = result.project_profile

    assert result.status is ParseStatus.PARTIAL
    assert profile is not None
    assert profile.parser_status is ParseStatus.PARTIAL
    assert profile.project_id == "sample-project"
    assert profile.python_requirement == "==3.11.*"
    assert profile.source_manifests == [
        "environment.yml",
        "requirements.txt",
        "requirements/base.txt",
    ]
    assert result.parsed_count == len(profile.dependencies) == 10
    # base.txt is reached only through requirements.txt, so numpy appears
    # once from pip and once from conda.
    pip_numpy = [
        d for d in profile.dependencies
        if d.normalized_name == "numpy" and d.package_manager is PackageManager.PIP
    ]
    assert len(pip_numpy) == 1
    assert sorted(e.raw_manifest_entry for e in result.unsupported_entries) == [
        "-e .",
        "scipy[version='>=1.0']",
    ]
    assert any("'numpy' is declared with different constraints" in w for w in result.warnings)


def test_failed_parse_has_no_profile() -> None:
    result = parse_manifest_text("???", "requirements.txt", project_name="Broken")

    assert result.status is ParseStatus.FAILED
    assert result.project_profile is None
    assert result.unsupported_count == 1


def test_empty_manifest_is_a_successful_parse_with_a_warning() -> None:
    result = parse_manifest_text("", "requirements.txt", project_name="Empty")

    assert result.status is ParseStatus.SUCCESS
    assert result.project_profile is not None
    assert result.project_profile.dependencies == []
    assert result.warnings


def test_project_without_manifests_fails(tmp_path: Path) -> None:
    (tmp_path / "setup.py").write_text("", encoding="utf-8")

    result = parse_project(tmp_path)

    assert result.status is ParseStatus.FAILED
    assert "No supported manifest" in result.errors[0]


def test_project_root_must_be_a_directory(tmp_path: Path) -> None:
    result = parse_project(tmp_path / "missing")

    assert result.status is ParseStatus.FAILED
    assert result.errors


# -- request parsing ---------------------------------------------------------


@pytest.mark.parametrize("encode", [lambda p: p, json.dumps, lambda p: json.dumps(p).encode()])
def test_example_request_is_parsed(encode) -> None:
    request = parse_analysis_request(encode(EXAMPLE_REQUEST))

    assert request.schema_version == "1.0"
    assert request.hardware.target_id == "gpu-001"
    assert request.hardware.compute_backend == "CUDA"
    assert request.parse_result.status is ParseStatus.SUCCESS
    profile = request.parse_result.project_profile
    assert profile.project_id == "project-001"
    assert profile.project_name == "My PyTorch Project"
    assert [d.normalized_name for d in profile.dependencies] == ["torch"]


def test_environment_request_uses_environment_text() -> None:
    payload = json.loads(json.dumps(EXAMPLE_REQUEST))
    payload["project"] = {
        "project_id": "p",
        "project_name": "Conda project",
        "manifest_type": "environment.yml",
        "environment_text": "dependencies:\n  - python=3.11\n",
    }

    request = parse_analysis_request(payload)

    assert request.parse_result.project_profile.python_requirement == "==3.11.*"


def test_pyproject_request_uses_shared_manifest_text_and_preserves_source() -> None:
    payload = json.loads(json.dumps(EXAMPLE_REQUEST))
    payload["project"] = {
        "project_id": "p",
        "project_name": "Python project",
        "manifest_type": "pyproject.toml",
        "requirements_text": '[project]\ndependencies = ["torch==2.5.0"]\n',
        "source_file": "nested/pyproject.toml",
    }

    request = parse_analysis_request(payload)

    assert request.parse_result.status is ParseStatus.SUCCESS
    assert request.parse_result.project_profile.source_manifests == [
        "nested/pyproject.toml"
    ]


@pytest.mark.parametrize(
    ("mutate", "message"),
    [
        (lambda p: p.update(schema_version="2.0"), "schema_version"),
        (lambda p: p.pop("hardware"), "'hardware'"),
        (lambda p: p["project"].pop("project_id"), "project_id"),
        (lambda p: p["project"].update(manifest_type="setup.py"), "Unsupported manifest type"),
        (lambda p: p["project"].pop("requirements_text"), "requirements_text"),
        (lambda p: p["hardware"].pop("target_id"), "Invalid 'hardware'"),
    ],
)
def test_malformed_requests_raise(mutate, message: str) -> None:
    payload = json.loads(json.dumps(EXAMPLE_REQUEST))
    mutate(payload)

    with pytest.raises(AnalysisRequestError, match=message):
        parse_analysis_request(payload)


def test_invalid_json_request_raises() -> None:
    with pytest.raises(AnalysisRequestError, match="not valid JSON"):
        parse_analysis_request("{not json")


def test_invalid_utf8_request_bytes_raise_analysis_request_error() -> None:
    with pytest.raises(AnalysisRequestError, match="not valid JSON"):
        parse_analysis_request(b'{"schema_version":"1.0","bad":"\xff"}')


@pytest.mark.parametrize(
    "schema_value",
    [[], {}, 1, True, None],
)
def test_non_string_schema_version_raises_analysis_request_error(schema_value) -> None:
    payload = json.loads(json.dumps(EXAMPLE_REQUEST))
    payload["schema_version"] = schema_value

    with pytest.raises(AnalysisRequestError, match="schema_version"):
        parse_analysis_request(payload)


@pytest.mark.parametrize(
    "field",
    ["project_id", "project_name", "manifest_type", "requirements_text"],
)
def test_non_string_project_fields_raise_analysis_request_error(field: str) -> None:
    payload = json.loads(json.dumps(EXAMPLE_REQUEST))
    payload["project"][field] = ["not", "a", "string"]

    with pytest.raises(AnalysisRequestError):
        parse_analysis_request(payload)


def test_non_json_python_values_raise_analysis_request_error() -> None:
    payload = json.loads(json.dumps(EXAMPLE_REQUEST))
    payload["hardware"]["vendor"] = {"unexpected": {1, 2}}

    with pytest.raises(AnalysisRequestError, match="JSON-compatible"):
        parse_analysis_request(payload)

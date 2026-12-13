"""CLI integration tests, including acceptance by the Express Zod schema."""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _request() -> dict[str, object]:
    return {
        "schema_version": "1.0",
        "project": {
            "project_id": "project-1",
            "project_name": "Example AI project",
            "manifest_type": "requirements.txt",
            "requirements_text": "torch==2.5.0\n",
        },
        "hardware": {
            "target_id": "target-1",
            "name": "Unknown hardware",
            "vendor": "nvidia",
        },
    }


def _run_cli(input_file: Path) -> subprocess.CompletedProcess[str]:
    environment = os.environ.copy()
    source_path = str(PROJECT_ROOT / "src")
    environment["PYTHONPATH"] = os.pathsep.join(
        filter(None, (source_path, environment.get("PYTHONPATH")))
    )
    return subprocess.run(
        [
            sys.executable,
            "-m",
            "accelguard.cli",
            "analyze",
            "--input",
            str(input_file),
        ],
        cwd=PROJECT_ROOT,
        env=environment,
        capture_output=True,
        text=True,
        check=False,
    )


def test_cli_emits_one_valid_transport_json_line(tmp_path: Path) -> None:
    input_file = tmp_path / "request.json"
    input_file.write_text(json.dumps(_request()), encoding="utf-8")

    completed = _run_cli(input_file)

    assert completed.returncode == 0
    assert completed.stderr == ""
    assert len(completed.stdout.splitlines()) == 1
    response = json.loads(completed.stdout)
    assert response["schema_version"] == "1.0"
    assert response["status"] == "ok"
    assert response["mode"] == "real"
    assert response["result"]["verdict"] == "insufficient_information"
    assert response["result"]["risk_level"] is None
    assert response["result"]["analysis_metadata"]["risk_assessment"] == "not_performed"
    assert {
        "analysis_id",
        "target_id",
        "verdict",
        "risk_level",
        "findings",
        "recommendations",
        "analysis_metadata",
        "validation_status",
    } <= response["result"].keys()


@pytest.mark.parametrize(
    ("manifest_type", "manifest_text", "dependency_count"),
    [
        ("requirements.txt", "torch==2.5.0\n", 1),
        (
            "environment.yml",
            "dependencies:\n  - python=3.11\n  - pip:\n      - torch==2.5.0\n",
            2,
        ),
        ("pyproject.toml", '[project]\ndependencies = ["torch==2.5.0"]\n', 1),
    ],
)
def test_cli_transports_each_supported_manifest_type(
    tmp_path: Path,
    manifest_type: str,
    manifest_text: str,
    dependency_count: int,
) -> None:
    request = _request()
    request["project"] = {
        **request["project"],
        "manifest_type": manifest_type,
        "source_file": f"nested/{manifest_type}",
        "requirements_text": manifest_text,
    }
    input_file = tmp_path / "request.json"
    input_file.write_text(json.dumps(request), encoding="utf-8")

    completed = _run_cli(input_file)

    assert completed.returncode == 0, completed.stderr
    response = json.loads(completed.stdout)
    assert response["schema_version"] == "1.0"
    assert response["status"] == "ok"
    assert response["mode"] == "real"
    assert response["result"]["analysis_metadata"]["parser_status"] == "success"
    assert response["result"]["analysis_metadata"]["dependency_count"] == dependency_count


def test_cli_rejects_invalid_json_without_stdout(tmp_path: Path) -> None:
    input_file = tmp_path / "invalid.json"
    input_file.write_text("{invalid", encoding="utf-8")

    completed = _run_cli(input_file)

    assert completed.returncode == 2
    assert completed.stdout == ""
    assert "Invalid JSON input" in completed.stderr


@pytest.mark.parametrize(
    ("change", "expected_error"),
    [
        ({"schema_version": "2.0"}, "schema_version"),
        (
            {"project": {"project_id": "project-1", "project_name": "Example", "manifest_type": "requirements.txt", "requirements_text": ""}},
            "requirements_text",
        ),
        (
            {"project": {"project_id": "project-1", "project_name": "Example", "requirements_text": "torch"}},
            "manifest_type",
        ),
    ],
)
def test_cli_rejects_invalid_schema_and_missing_manifest_text(
    tmp_path: Path,
    change: dict[str, object],
    expected_error: str,
) -> None:
    request = _request()
    request.update(change)
    input_file = tmp_path / "invalid-request.json"
    input_file.write_text(json.dumps(request), encoding="utf-8")

    completed = _run_cli(input_file)

    assert completed.returncode == 2
    assert completed.stdout == ""
    assert expected_error in completed.stderr


def test_cli_rejects_missing_input_file_with_usage_error(tmp_path: Path) -> None:
    completed = _run_cli(tmp_path / "missing.json")

    assert completed.returncode == 2
    assert completed.stdout == ""
    assert "existing JSON file" in completed.stderr


def test_cli_rejects_malformed_environment_manifest(tmp_path: Path) -> None:
    request = _request()
    request["project"] = {
        **request["project"],
        "manifest_type": "environment.yml",
        "requirements_text": "dependencies: [",
    }
    input_file = tmp_path / "invalid-environment.json"
    input_file.write_text(json.dumps(request), encoding="utf-8")

    completed = _run_cli(input_file)

    assert completed.returncode == 3
    assert completed.stdout == ""
    assert "invalid YAML" in completed.stderr


def test_cli_rejects_malformed_pyproject_manifest(tmp_path: Path) -> None:
    request = _request()
    request["project"] = {
        **request["project"],
        "manifest_type": "pyproject.toml",
        "requirements_text": "[project\nname = 'broken'",
    }
    input_file = tmp_path / "invalid-pyproject.json"
    input_file.write_text(json.dumps(request), encoding="utf-8")

    completed = _run_cli(input_file)

    assert completed.returncode == 3
    assert completed.stdout == ""
    assert "Invalid pyproject.toml" in completed.stderr


def test_cli_accepts_environment_manifest_and_minimal_hardware(tmp_path: Path) -> None:
    request = _request()
    request["project"] = {
        **request["project"],
        "manifest_type": "environment.yml",
        "requirements_text": "dependencies:\n  - python=3.11\n  - pip:\n      - torch==2.5.0\n",
    }
    request["hardware"] = {
        "target_id": "target-1",
        "name": "Unspecified hardware",
        "vendor": "nvidia",
    }
    input_file = tmp_path / "minimal-hardware.json"
    input_file.write_text(json.dumps(request), encoding="utf-8")

    completed = _run_cli(input_file)

    assert completed.returncode == 0
    response = json.loads(completed.stdout)
    assert response["result"]["verdict"] == "insufficient_information"
    assert response["result"]["analysis_metadata"]["hardware_facts_provided"] == 1


def test_cli_reports_partial_manifest_without_failing(tmp_path: Path) -> None:
    request = _request()
    request["project"] = {
        **request["project"],
        "requirements_text": "torch==2.5.0\n-r nested.txt\n",
    }
    input_file = tmp_path / "partial-manifest.json"
    input_file.write_text(json.dumps(request), encoding="utf-8")

    completed = _run_cli(input_file)

    assert completed.returncode == 0
    response = json.loads(completed.stdout)
    assert response["result"]["verdict"] == "insufficient_information"
    assert response["result"]["analysis_metadata"]["parser_status"] == "partial"


def test_cli_preserves_selected_manifest_path_for_parser_provenance() -> None:
    from accelguard.api import parse_analysis_request
    from accelguard.cli import _manifest_result

    request = _request()
    request["project"] = {
        **request["project"],
        "source_file": "nested/requirements.txt",
    }

    parsed_request = parse_analysis_request(request)
    parse_result = _manifest_result(parsed_request)

    assert parse_result.project_profile is not None
    assert parse_result.project_profile.source_manifests == ["nested/requirements.txt"]


def test_python_request_manifest_limit_counts_unicode_code_points() -> None:
    from pydantic import ValidationError

    from accelguard.api import AnalysisProjectRequest, MAX_MANIFEST_TEXT_CODE_POINTS

    project = {
        "project_id": "project-1",
        "project_name": "Example",
        "manifest_type": "requirements.txt",
        "requirements_text": "",
    }
    exactly_at_limit = f"{'a' * (MAX_MANIFEST_TEXT_CODE_POINTS - 1)}😀"
    accepted = AnalysisProjectRequest.model_validate({
        **project,
        "requirements_text": exactly_at_limit,
    })
    assert len(accepted.requirements_text) == MAX_MANIFEST_TEXT_CODE_POINTS

    with pytest.raises(ValidationError):
        AnalysisProjectRequest.model_validate({
            **project,
            "requirements_text": f"{exactly_at_limit}😀",
        })


def test_python_request_source_file_validation() -> None:
    from pydantic import ValidationError

    from accelguard.api import AnalysisProjectRequest

    project = {
        "project_id": "project-1",
        "project_name": "Example",
        "manifest_type": "requirements.txt",
        "requirements_text": "torch==2.5.0\n",
    }
    assert AnalysisProjectRequest.model_validate(project).source_file is None
    assert AnalysisProjectRequest.model_validate({
        **project,
        "source_file": None,
    }).source_file is None
    assert AnalysisProjectRequest.model_validate({
        **project,
        "source_file": " nested/requirements.txt ",
    }).source_file == " nested/requirements.txt "

    for invalid_source_file in ("", " \t ", "\u0085", "p" * 1_001):
        with pytest.raises(ValidationError):
            AnalysisProjectRequest.model_validate({
                **project,
                "source_file": invalid_source_file,
            })

    exactly_at_path_limit = f"{'p' * 999}😀"
    assert AnalysisProjectRequest.model_validate({
        **project,
        "source_file": exactly_at_path_limit,
    }).source_file == exactly_at_path_limit


def test_cli_response_is_accepted_by_express_zod_schema(tmp_path: Path) -> None:
    node = shutil.which("node")
    tsx_package = PROJECT_ROOT / "node_modules" / "tsx"
    if node is None or not tsx_package.exists():
        pytest.skip("Node.js and the project tsx dependency are required for this contract test.")

    input_file = tmp_path / "request.json"
    input_file.write_text(json.dumps(_request()), encoding="utf-8")
    cli_result = _run_cli(input_file)
    assert cli_result.returncode == 0, cli_result.stderr

    validator = """
import { pythonAnalyzeResponseSchema } from './server/schemas.ts';
let input = '';
for await (const chunk of process.stdin) input += chunk;
const parsed = pythonAnalyzeResponseSchema.safeParse(JSON.parse(input));
if (!parsed.success) {
  console.error(JSON.stringify(parsed.error.issues));
  process.exitCode = 1;
}
"""
    validation = subprocess.run(
        [
            node,
            "--import",
            "tsx",
            "--input-type=module",
            "--eval",
            validator,
        ],
        cwd=PROJECT_ROOT,
        input=cli_result.stdout,
        capture_output=True,
        text=True,
        check=False,
    )
    assert validation.returncode == 0, validation.stderr

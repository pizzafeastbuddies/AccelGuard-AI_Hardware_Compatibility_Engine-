"""Typer command-line interface for static AccelGuard analysis."""

import json
from pathlib import Path

import typer
from pydantic import ValidationError

from accelguard.api import (
    AnalysisHardwareRequest,
    AnalysisRequest,
    analyze_project,
    parse_analysis_request,
)
from accelguard.models import HardwareProfile
from accelguard.models.enums import ParseStatus
from accelguard.models.result import ParseResult
from accelguard.parsers.environment_yml import parse_environment_yml_text
from accelguard.parsers.pyproject import parse_pyproject_text
from accelguard.parsers.requirements import parse_requirements_text
from accelguard.reporting import to_transport_json

MAX_REQUEST_BYTES = 1_048_576

app = typer.Typer(
    name="accelguard",
    help="Static manifest-based AI hardware compatibility analysis.",
    no_args_is_help=True,
)


@app.callback()
def cli() -> None:
    """Run static analysis without installing dependencies or executing project code."""


def _hardware_profile(request: AnalysisHardwareRequest) -> HardwareProfile:
    return HardwareProfile(
        target_id=request.target_id,
        name=request.name,
        operating_system=request.operating_system,
        os_version=request.os_version,
        architecture=request.architecture,
        vendor=request.vendor,
        device_name=request.device_name,
        compute_backend=request.compute_backend,
        driver_version=request.driver_version,
        python_version=request.python_version,
        framework_versions=request.framework_versions,
        preset_id=request.preset_id,
    )


def _manifest_result(request: AnalysisRequest) -> ParseResult:
    project = request.project
    manifest_type = project.manifest_type
    parser_options = {
        "source_file": project.source_file or manifest_type,
        "project_id": project.project_id,
        "project_name": project.project_name,
    }
    if manifest_type == "requirements.txt":
        return parse_requirements_text(project.requirements_text, **parser_options)
    if manifest_type == "environment.yml":
        return parse_environment_yml_text(project.requirements_text, **parser_options)
    return parse_pyproject_text(project.requirements_text, **parser_options)


@app.command()
def analyze(
    input_file: Path = typer.Option(
        ...,
        "--input",
        help="Path to a schema-versioned JSON analysis request.",
        dir_okay=False,
        readable=True,
    ),
) -> None:
    """Analyze the manifest text embedded in a version 1.0 JSON request."""
    try:
        if not input_file.is_file():
            typer.echo("Input must be an existing JSON file.", err=True)
            raise typer.Exit(code=2)
        with input_file.open("rb") as input_stream:
            request_bytes = input_stream.read(MAX_REQUEST_BYTES + 1)
        if len(request_bytes) > MAX_REQUEST_BYTES:
            typer.echo("Input JSON exceeds the 1 MiB request limit.", err=True)
            raise typer.Exit(code=2)
        raw_request = request_bytes.decode("utf-8")
    except (OSError, UnicodeError) as error:
        typer.echo(f"Could not read input JSON: {error}", err=True)
        raise typer.Exit(code=2) from error

    try:
        payload = json.loads(raw_request)
    except json.JSONDecodeError as error:
        typer.echo(f"Invalid JSON input: {error.msg} at line {error.lineno}.", err=True)
        raise typer.Exit(code=2) from error

    try:
        request = parse_analysis_request(payload)
    except ValidationError as error:
        typer.echo(f"Invalid analysis request: {error}", err=True)
        raise typer.Exit(code=2) from error

    parse_result = _manifest_result(request)
    if parse_result.status is ParseStatus.FAILED:
        typer.echo(
            "; ".join(parse_result.errors) or "Manifest could not be parsed.",
            err=True,
        )
        raise typer.Exit(code=3)
    if parse_result.project_profile is None:
        typer.echo("Manifest parser did not produce a project profile.", err=True)
        raise typer.Exit(code=3)

    result = analyze_project(
        parse_result.project_profile,
        [_hardware_profile(request.hardware)],
    )[0]
    typer.echo(to_transport_json(result))


def main() -> None:
    """Run the AccelGuard CLI."""
    app()


if __name__ == "__main__":
    main()

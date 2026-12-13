"""Parsing of the versioned JSON analysis request.

Example request (schema 1.0)::

    {
      "schema_version": "1.0",
      "project": {
        "project_id": "project-001",
        "project_name": "My PyTorch Project",
        "manifest_type": "requirements.txt",
        "requirements_text": "torch==2.5.0"
      },
      "hardware": {
        "target_id": "gpu-001",
        "name": "NVIDIA GPU",
        "vendor": "NVIDIA",
        "compute_backend": "CUDA"
      }
    }

For ``environment.yml`` the manifest content goes in ``environment_text``;
``manifest_text`` is accepted for either type.
"""

import json
import math
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from accelguard.models import HardwareProfile, ParseResult
from accelguard.parsers.project import (
    ENVIRONMENT_YML,
    PYPROJECT_TOML,
    REQUIREMENTS_TXT,
    parse_manifest_text,
    resolve_manifest_type,
)

SUPPORTED_SCHEMA_VERSIONS = frozenset({"1.0"})

_TEXT_FIELDS = {
    REQUIREMENTS_TXT: ("requirements_text", "manifest_text"),
    ENVIRONMENT_YML: ("environment_text", "requirements_text", "manifest_text"),
    PYPROJECT_TOML: ("pyproject_text", "requirements_text", "manifest_text"),
}
_MAX_SOURCE_FILE_LENGTH = 1_000


class AnalysisRequestError(ValueError):
    """The request payload is malformed or uses an unsupported schema."""


@dataclass(frozen=True)
class AnalysisRequest:
    """A validated request: the parsed project and the requested target."""

    schema_version: str
    parse_result: ParseResult
    hardware: HardwareProfile


def _require_string(container: Mapping[str, Any], key: str, where: str) -> str:
    value = container.get(key)
    if not isinstance(value, str) or not value.strip():
        raise AnalysisRequestError(f"'{where}.{key}' must be a non-empty string.")
    return value.strip()


def _validate_json_value(value: Any, where: str = "request") -> None:
    """Reject Python-only values that cannot appear in a JSON request."""
    if value is None or isinstance(value, (str, bool, int)):
        return
    if isinstance(value, float):
        if not math.isfinite(value):
            raise AnalysisRequestError(f"'{where}' contains a non-JSON number.")
        return
    if isinstance(value, Mapping):
        for key, item in value.items():
            if not isinstance(key, str):
                raise AnalysisRequestError(f"'{where}' must use string keys.")
            _validate_json_value(item, f"{where}.{key}")
        return
    if isinstance(value, list):
        for index, item in enumerate(value):
            _validate_json_value(item, f"{where}[{index}]")
        return
    raise AnalysisRequestError(f"'{where}' contains a value that is not JSON-compatible.")


def parse_analysis_request(payload: Mapping[str, Any] | str | bytes) -> AnalysisRequest:
    """Validate a request payload and parse its inline manifest.

    Structural problems raise :class:`AnalysisRequestError`. Problems inside
    the manifest itself do not raise; they are reported on the returned
    ``ParseResult`` (``partial`` or ``failed``).
    """
    if isinstance(payload, (str, bytes)):
        try:
            payload = json.loads(payload)
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise AnalysisRequestError(f"Request is not valid JSON: {exc}") from exc
    if not isinstance(payload, Mapping):
        raise AnalysisRequestError("Request must be a JSON object.")
    _validate_json_value(payload)

    schema_version = payload.get("schema_version")
    if not isinstance(schema_version, str) or schema_version not in SUPPORTED_SCHEMA_VERSIONS:
        supported = ", ".join(sorted(SUPPORTED_SCHEMA_VERSIONS))
        raise AnalysisRequestError(
            f"Unsupported schema_version {schema_version!r}; supported: {supported}."
        )

    project = payload.get("project")
    if not isinstance(project, Mapping):
        raise AnalysisRequestError("'project' must be an object.")
    hardware = payload.get("hardware")
    if not isinstance(hardware, Mapping):
        raise AnalysisRequestError("'hardware' must be an object.")

    project_id = _require_string(project, "project_id", "project")
    project_name = _require_string(project, "project_name", "project")
    try:
        manifest_type = resolve_manifest_type(
            _require_string(project, "manifest_type", "project")
        )
    except ValueError as exc:
        raise AnalysisRequestError(str(exc)) from exc

    text_fields = _TEXT_FIELDS[manifest_type]
    text = next((project[f] for f in text_fields if f in project), None)
    if not isinstance(text, str):
        raise AnalysisRequestError(
            f"'project.{text_fields[0]}' must contain the {manifest_type} content."
        )
    source_file = project.get("source_file")
    if source_file is not None and (
        not isinstance(source_file, str)
        or not source_file.strip()
        or len(source_file) > _MAX_SOURCE_FILE_LENGTH
    ):
        raise AnalysisRequestError(
            "'project.source_file' must be a non-empty string of at most "
            f"{_MAX_SOURCE_FILE_LENGTH} characters."
        )

    try:
        target = HardwareProfile.model_validate(dict(hardware))
    except ValidationError as exc:
        raise AnalysisRequestError(f"Invalid 'hardware' target: {exc}") from exc

    parse_result = parse_manifest_text(
        text,
        manifest_type,
        project_id=project_id,
        project_name=project_name,
        source_file=source_file,
    )
    return AnalysisRequest(
        schema_version=schema_version,
        parse_result=parse_result,
        hardware=target,
    )

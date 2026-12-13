"""Smoke checks for the package structure and public import boundaries."""

from importlib import import_module

from pydantic import BaseModel

from accelguard import (
    AnalysisResult,
    Dependency,
    Finding,
    HardwareProfile,
    ParseResult,
    ProjectProfile,
    __version__,
)
from accelguard.api import analyze_project
from accelguard.cli import app
from accelguard.models import HardwareTarget, Project


def test_package_version_and_public_interfaces_are_available() -> None:
    assert __version__ == "0.1.0"
    assert callable(analyze_project)
    assert app.info.name == "accelguard"
    assert Project is ProjectProfile
    assert HardwareTarget is HardwareProfile


def test_public_models_are_pydantic_data_contracts() -> None:
    for model in (
        AnalysisResult,
        Dependency,
        Finding,
        HardwareProfile,
        ParseResult,
        ProjectProfile,
    ):
        assert issubclass(model, BaseModel)


def test_engine_modules_import_without_circular_dependencies() -> None:
    modules = (
        "accelguard.parsers.requirements",
        "accelguard.parsers.environment_yml",
        "accelguard.parsers.pyproject",
        "accelguard.parsers.normalizer",
        "accelguard.hardware.presets",
        "accelguard.hardware.target_manager",
        "accelguard.core.analyzer",
        "accelguard.core.rules",
        "accelguard.core.risk",
        "accelguard.core.comparison",
        "accelguard.reporting.reporter",
    )

    for module in modules:
        assert import_module(module)

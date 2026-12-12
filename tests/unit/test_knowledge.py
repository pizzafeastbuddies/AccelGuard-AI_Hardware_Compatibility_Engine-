"""Loading and validation checks for curated compatibility knowledge."""

from copy import deepcopy

import pytest
from pydantic import ValidationError

from accelguard.knowledge import (
    CompatibilityRecord,
    load_pytorch_compatibility_knowledge,
    validate_compatibility_records,
)


def test_bundled_records_load_with_unique_ids_and_https_sources() -> None:
    records = load_pytorch_compatibility_knowledge()

    assert {record.backend for record in records} == {"CUDA", "ROCm", "XPU", "CPU"}
    assert len({record.id for record in records}) == len(records)
    assert all(
        source_url.startswith("https://")
        for record in records
        for source_url in record.source_urls
    )
    assert all(record.last_verified.isoformat() == "2026-12-12" for record in records)


def test_unknown_cuda_pairing_remains_unknown_and_explains_null_requirements() -> None:
    record = next(
        record
        for record in load_pytorch_compatibility_knowledge()
        if record.backend == "CUDA"
    )

    assert record.support_status == "unknown"
    assert record.runtime_requirements is None
    assert record.driver_requirements is None
    assert set(record.unknown_fields) == {
        "runtime_requirements",
        "driver_requirements",
    }
    assert any(
        "minor-version compatibility driver floors" in fact
        for fact in record.general_compatibility_facts
    )
    assert "specific PyTorch wheel" in record.general_compatibility_facts[0]


def test_rocm_supported_status_is_limited_to_documented_installation_options() -> None:
    record = next(
        record
        for record in load_pytorch_compatibility_knowledge()
        if record.backend == "ROCm"
    )

    assert record.support_status == "supported"
    assert "Instinct, Radeon, and Ryzen APU" in record.hardware_constraints[0]
    assert "Ubuntu 26.04" in record.os_constraints[0]
    assert any(
        "PyTorch 2.15.0" in constraint for constraint in record.version_constraints
    )
    assert any(
        "ROCm 10.2.0" in constraint for constraint in record.version_constraints
    )
    assert record.installation_methods
    assert "does not mean every GPU family/model" in record.explanation


def test_xpu_records_wheel_and_platform_runtime_facts_separately() -> None:
    record = next(
        record
        for record in load_pytorch_compatibility_knowledge()
        if record.backend == "XPU"
    )

    assert record.wheel_runtime_dependencies
    assert record.linux_validated_components
    assert record.windows_host_driver_requirements
    assert record.wsl2_guest_runtime_requirements
    assert "libze-intel-gpu1" in record.wsl2_guest_runtime_requirements[0]
    assert "no Linux kernel-mode GPU driver" in record.wsl2_guest_runtime_requirements[0]


def test_validation_rejects_duplicate_ids() -> None:
    record = load_pytorch_compatibility_knowledge()[0].model_dump(mode="json")

    with pytest.raises(ValueError, match="IDs must be unique"):
        validate_compatibility_records([record, record])


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("source_urls", ["http://example.com/source"]),
        ("last_verified", "2026-02-30"),
        ("support_status", "not-known"),
    ],
)
def test_record_validation_rejects_invalid_source_date_or_status(
    field: str,
    value: object,
) -> None:
    record = load_pytorch_compatibility_knowledge()[0].model_dump(mode="json")
    record[field] = value

    with pytest.raises(ValidationError):
        CompatibilityRecord.model_validate(record)


def test_null_requirement_must_be_marked_as_unknown() -> None:
    record = deepcopy(
        load_pytorch_compatibility_knowledge()[0].model_dump(mode="json")
    )
    record["unknown_fields"] = ["runtime_requirements"]

    with pytest.raises(ValidationError, match="exactly match null requirements"):
        CompatibilityRecord.model_validate(record)


def test_unknown_status_is_not_rewritten_as_unsupported() -> None:
    cuda_record = next(
        record
        for record in load_pytorch_compatibility_knowledge()
        if record.backend == "CUDA"
    )

    assert cuda_record.support_status == "unknown"
    assert cuda_record.support_status != "unsupported"

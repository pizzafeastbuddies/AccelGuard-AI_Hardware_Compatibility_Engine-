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

    assert {record.backend for record in records} == {
        "CUDA",
        "ROCm",
        "XPU",
        "CPU",
        "MPS",
    }
    assert len({record.id for record in records}) == len(records)
    assert all(
        source_url.startswith("https://")
        for record in records
        for source_url in record.source_urls
    )
    assert all(
        record.last_verified.isoformat() in {"2026-12-12", "2026-12-13"}
        for record in records
    )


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
        "driver >=450" in fact
        for fact in record.general_compatibility_facts
    )
    assert "specific PyTorch wheel" in record.general_compatibility_facts[0]


def test_cuda_2150_keeps_channel_architecture_and_driver_evidence_scoped() -> None:
    record = next(
        record
        for record in load_pytorch_compatibility_knowledge()
        if record.id == "pytorch-cuda-2150-pip-wheels"
    )

    assert record.support_status == "unknown"
    assert record.driver_requirements is None
    assert set(record.wheel_tags) == {
        "cu132 (stable CUDA 13.2 wheel)",
        "cu134 (CUDA 13.4 experimental wheel)",
    }
    assert any(
        "sm_86" in item and "SASS" in item for item in record.architecture_support
    )
    assert any("sm_89" in item for item in record.architecture_support)
    assert len(record.distribution_channels) == 1
    assert "pip wheels" in record.distribution_channels[0]
    assert "not NVIDIA NGC" in record.distribution_channels[0]


def test_rocm_supported_status_is_limited_to_documented_installation_options() -> None:
    record = next(
        record
        for record in load_pytorch_compatibility_knowledge()
        if record.backend == "ROCm"
    )

    assert record.support_status == "supported"
    assert "Instinct, Radeon, and Ryzen APU" in record.hardware_constraints[0]
    assert any("Ubuntu 26.04" in constraint for constraint in record.os_constraints)
    assert any(
        "PyTorch 2.15.0" in constraint for constraint in record.version_constraints
    )
    assert any("10.2.0" in release for release in record.validated_releases)
    assert record.installation_methods
    assert "does not mean every GPU family/model" in record.explanation


def test_rocm_wheel_tags_are_separate_from_validated_sdk_release() -> None:
    record = next(
        record
        for record in load_pytorch_compatibility_knowledge()
        if record.backend == "ROCm"
    )

    assert any("rocm7.14" in tag for tag in record.wheel_tags)
    assert any("rocm10.0" in tag for tag in record.wheel_tags)
    assert any("10.2.0" in release for release in record.validated_releases)
    assert "3.11 through 3.14" in record.python_constraints[0]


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
    assert (
        "no Linux kernel-mode GPU driver"
        in record.wsl2_guest_runtime_requirements[0]
    )
    assert "32.0.101.9033" in record.windows_host_driver_requirements[0]
    assert not any(
        "32.0.101.9175" in item
        for item in record.windows_host_driver_requirements
    )
    assert any("/2-15.html" in url for url in record.source_urls)


def test_ngc_container_is_separate_from_stable_pip_wheel_record() -> None:
    record = next(
        record
        for record in load_pytorch_compatibility_knowledge()
        if record.id == "pytorch-ngc-2610-container"
    )

    assert record.distribution_channels == ["NVIDIA NGC container image"]
    assert "2.15.0a0" in record.version_constraints[0]
    assert "13.4.3" in record.runtime_requirements
    assert record.driver_requirements is None


def test_mps_requirements_preserve_pytorch_document_scope() -> None:
    record = next(
        record
        for record in load_pytorch_compatibility_knowledge()
        if record.backend == "MPS"
    )

    assert record.evidence_status == "partially_verified"
    assert "macOS 15.0+" in record.os_constraints[0]
    assert "not an Apple-published" in record.os_constraints[0]
    assert any("float64" in limitation for limitation in record.limitations)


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

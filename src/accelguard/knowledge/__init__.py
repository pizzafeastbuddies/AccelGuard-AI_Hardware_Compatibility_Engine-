"""Curated, source-backed framework compatibility knowledge."""

from accelguard.knowledge.loader import (
    CompatibilityRecord,
    load_pytorch_compatibility_knowledge,
    validate_compatibility_records,
)

__all__ = [
    "CompatibilityRecord",
    "load_pytorch_compatibility_knowledge",
    "validate_compatibility_records",
]

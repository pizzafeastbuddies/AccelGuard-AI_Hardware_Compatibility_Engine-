"""Controlled values used by the public data contracts."""

from enum import StrEnum


class PackageManager(StrEnum):
    PIP = "pip"
    CONDA = "conda"


class DependencySourceType(StrEnum):
    REGISTRY = "registry"
    GIT = "git"
    LOCAL = "local"
    OTHER = "other"


class ParseStatus(StrEnum):
    SUCCESS = "success"
    PARTIAL = "partial"
    FAILED = "failed"


class OperatingSystem(StrEnum):
    LINUX = "linux"
    WINDOWS = "windows"
    MACOS = "macos"


class CompletenessStatus(StrEnum):
    COMPLETE = "complete"
    PARTIAL = "partial"
    UNKNOWN = "unknown"


class EvidenceType(StrEnum):
    MANIFEST = "manifest"
    HARDWARE_PROFILE = "hardware_profile"
    USER_INPUT = "user_input"
    SYSTEM_METADATA = "system_metadata"
    UNKNOWN = "unknown"


class FindingSeverity(StrEnum):
    INFO = "info"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"
    UNKNOWN = "unknown"


class ConfidenceLevel(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    UNKNOWN = "unknown"


class Verdict(StrEnum):
    COMPATIBLE = "compatible"
    INCOMPATIBLE = "incompatible"
    NEEDS_VALIDATION = "needs_validation"
    INSUFFICIENT_INFORMATION = "insufficient_information"


class RiskLevel(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class ValidationStatus(StrEnum):
    NOT_RUN = "not_run"
    PASSED = "passed"
    PARTIAL = "partial"
    FAILED = "failed"
    NOT_APPLICABLE = "not_applicable"

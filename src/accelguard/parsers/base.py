"""Shared intermediate output for the manifest parsers.

Each manifest reader produces a :class:`ManifestParseOutput`. The project
builder merges these into the public ``ProjectProfile`` and ``ParseResult``
contracts, so parsers never decide the overall parse status themselves.
"""

import codecs
from dataclasses import dataclass, field
from pathlib import Path

from accelguard.models import Dependency, UnsupportedManifestEntry


class ManifestParseError(ValueError):
    """Raised when a manifest cannot be read or decoded at all."""


def read_manifest_text(path: Path) -> str:
    """Read a manifest as text, honouring UTF-8 and UTF-16 byte-order marks.

    ``pip freeze > requirements.txt`` in Windows PowerShell 5.1 writes UTF-16,
    so the BOM is checked before falling back to UTF-8. Raises ``OSError`` or
    ``UnicodeDecodeError`` when the file cannot be read.
    """
    data = path.read_bytes()
    if data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return data.decode("utf-16")
    return data.decode("utf-8-sig")


@dataclass
class ManifestParseOutput:
    """Everything one manifest (plus any files it includes) yielded."""

    source_file: str
    dependencies: list[Dependency] = field(default_factory=list)
    unsupported_entries: list[UnsupportedManifestEntry] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    python_requirement: str | None = None
    environment_name: str | None = None
    included_files: list[str] = field(default_factory=list)
    fatal: bool = False
    """True when the manifest itself could not be read or decoded."""

    def merge(self, other: "ManifestParseOutput") -> None:
        """Fold an included manifest's output into this one."""
        self.dependencies.extend(other.dependencies)
        self.unsupported_entries.extend(other.unsupported_entries)
        self.warnings.extend(other.warnings)
        self.errors.extend(other.errors)
        self.included_files.extend(other.included_files)
        if self.python_requirement is None:
            self.python_requirement = other.python_requirement

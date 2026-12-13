"""Parser for pip ``requirements.txt`` manifests.

The parser is static: it never installs packages, resolves versions, or
fetches remote files. Lines it cannot model are retained as
``UnsupportedManifestEntry`` records instead of being silently dropped.
"""

import posixpath
import re
from collections.abc import Iterable
from pathlib import Path
from urllib.parse import unquote, urlsplit

from packaging.requirements import InvalidRequirement, Requirement
from packaging.utils import (
    InvalidSdistFilename,
    InvalidWheelFilename,
    parse_sdist_filename,
    parse_wheel_filename,
)

from accelguard.models import (
    Dependency,
    DependencySourceType,
    PackageManager,
    UnsupportedManifestEntry,
)
from accelguard.parsers.base import (
    ManifestParseError,
    ManifestParseOutput,
    read_manifest_text,
)
from accelguard.parsers.normalizer import normalize_dependency

ScalarMetadata = str | int | float | bool | None
LogicalLine = tuple[int | None, str]

_COMMENT = re.compile(r"(^|\s+)#.*$")
# Per-requirement options such as ``--hash=sha256:...`` follow the requirement.
_REQUIREMENT_OPTION = re.compile(r"\s+--?[A-Za-z]")
_NAMED_URL = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._\-]*\s*(\[[^\]]*\])?\s*@")
_MARKER_SEPARATOR = re.compile(r"\s;|;\s")
_EGG_FRAGMENT = re.compile(r"[#&]egg=([A-Za-z0-9][A-Za-z0-9._\-]*)")
_LONG_OPTION = re.compile(r"^(--[A-Za-z0-9\-]+)(?:=|\s+)?(.*)$")
_SHORT_OPTION = re.compile(r"^(-[A-Za-z])\s*(.*)$")
_WINDOWS_PATH = re.compile(r"^[A-Za-z]:[\\/]")

_VCS_PREFIXES = ("git+", "hg+", "svn+", "bzr+")
_ARCHIVE_SUFFIXES = (".whl", ".tar.gz", ".tgz", ".tar.bz2", ".zip")

_INCLUDE_OPTIONS = {"-r", "--requirement"}
_CONSTRAINT_OPTIONS = {"-c", "--constraint"}
_EDITABLE_OPTIONS = {"-e", "--editable"}
_INDEX_OPTIONS = {"-i", "--index-url"}
_EXTRA_INDEX_OPTIONS = {"--extra-index-url"}
_FIND_LINKS_OPTIONS = {"-f", "--find-links"}
_IGNORED_GLOBAL_OPTIONS = {
    "--no-index",
    "--trusted-host",
    "--pre",
    "--prefer-binary",
    "--only-binary",
    "--no-binary",
    "--require-hashes",
    "--use-feature",
}
_MAX_INCLUDE_DEPTH = 10


def logical_lines(text: str) -> list[LogicalLine]:
    """Join backslash continuations and strip comments, as pip does.

    Returns ``(line_number, content)`` pairs, where the line number is the
    first physical line of the logical line. Blank results are dropped.
    """
    result: list[LogicalLine] = []
    buffer: list[str] = []
    start: int | None = None

    def flush() -> None:
        content = _COMMENT.sub("", "".join(buffer)).strip()
        if content:
            result.append((start, content))

    for number, physical in enumerate(text.splitlines(), start=1):
        line = physical.rstrip()
        if start is None:
            start = number
        if line.endswith("\\") and not line.lstrip().startswith("#"):
            buffer.append(line[:-1])
            continue
        buffer.append(line)
        flush()
        buffer, start = [], None
    if buffer:
        flush()
    return result


def _split_option(line: str) -> tuple[str, str]:
    match = _LONG_OPTION.match(line) or _SHORT_OPTION.match(line)
    if match is None:
        return line, ""
    return match.group(1), match.group(2).strip()


def _is_url(reference: str) -> bool:
    return "://" in reference or reference.lower().startswith(_VCS_PREFIXES)


def _is_local_path(reference: str) -> bool:
    return (
        reference.startswith((".", "~", "/", "\\"))
        or bool(_WINDOWS_PATH.match(reference))
        or reference.lower().startswith("file:")
    )


def _is_direct_reference(text: str) -> bool:
    """True for bare URLs, paths and archives that are not ``name @ url``."""
    if _NAMED_URL.match(text):
        return False
    return (
        _is_url(text)
        or _is_local_path(text)
        or "/" in text
        or "\\" in text
        or text.lower().endswith(_ARCHIVE_SUFFIXES)
    )


def _classify_reference(reference: str) -> DependencySourceType:
    lowered = reference.lower()
    if lowered.startswith("git+") or lowered.startswith("git://"):
        return DependencySourceType.GIT
    if _is_local_path(reference):
        return DependencySourceType.LOCAL
    if not _is_url(reference):
        # A relative path such as ``vendor/pkg.whl``.
        return DependencySourceType.LOCAL
    return DependencySourceType.OTHER


def _name_from_archive(reference: str) -> tuple[str, str | None] | None:
    """Read the package name and version from a wheel or sdist filename."""
    path = urlsplit(reference).path if _is_url(reference) else reference
    filename = unquote(path.replace("\\", "/").rsplit("/", 1)[-1])
    try:
        if filename.lower().endswith(".whl"):
            name, version, _build, _tags = parse_wheel_filename(filename)
            return str(name), str(version)
        if filename.lower().endswith((".tar.gz", ".zip")):
            name, version = parse_sdist_filename(filename)
            return str(name), str(version)
    except (InvalidWheelFilename, InvalidSdistFilename):
        return None
    return None


class _RequirementsReader:
    """Stateful reader: pip options apply to the whole requirement set."""

    def __init__(self, root_dir: Path | None) -> None:
        self.root_dir = root_dir.resolve() if root_dir is not None else None
        self.visited: set[Path] = set()
        self.index_url: str | None = None
        self.extra_index_urls: list[str] = []
        self.find_links: list[str] = []

    # -- line dispatch -----------------------------------------------------

    def read(
        self,
        lines: Iterable[LogicalLine],
        source_file: str,
        base_dir: Path | None,
        output: ManifestParseOutput,
        depth: int = 0,
    ) -> None:
        for line_number, line in lines:
            if line.startswith("-"):
                self._handle_option(
                    line, line_number, source_file, base_dir, output, depth
                )
            else:
                self._handle_requirement(line, line, line_number, source_file, output)

    def _handle_option(
        self,
        line: str,
        line_number: int | None,
        source_file: str,
        base_dir: Path | None,
        output: ManifestParseOutput,
        depth: int,
    ) -> None:
        option, value = _split_option(line)
        if option in _IGNORED_GLOBAL_OPTIONS:
            return
        if not value:
            self._unsupported(
                output, source_file, line, line_number,
                f"pip option '{option}' is missing a value or is not supported.",
            )
            return
        if option in _INCLUDE_OPTIONS:
            self._include(value, line, line_number, source_file, base_dir, output, depth)
        elif option in _CONSTRAINT_OPTIONS:
            output.warnings.append(
                f"{source_file}: constraints file '{value}' was not evaluated; "
                "its version pins are not reflected in the dependency list."
            )
        elif option in _EDITABLE_OPTIONS:
            self._handle_requirement(
                value, line, line_number, source_file, output, editable=True
            )
        elif option in _INDEX_OPTIONS:
            self.index_url = value
        elif option in _EXTRA_INDEX_OPTIONS:
            self.extra_index_urls.append(value)
        elif option in _FIND_LINKS_OPTIONS:
            self.find_links.append(value)
        else:
            self._unsupported(
                output, source_file, line, line_number,
                f"pip option '{option}' is not supported.",
            )

    # -- includes ----------------------------------------------------------

    def _include(
        self,
        reference: str,
        line: str,
        line_number: int | None,
        source_file: str,
        base_dir: Path | None,
        output: ManifestParseOutput,
        depth: int,
    ) -> None:
        if _is_url(reference):
            self._unsupported(
                output, source_file, line, line_number,
                "Remote requirement files are not fetched.",
            )
            return
        if base_dir is None or self.root_dir is None:
            self._unsupported(
                output, source_file, line, line_number,
                "Included requirement files cannot be resolved without a "
                "project directory.",
            )
            return
        if depth >= _MAX_INCLUDE_DEPTH:
            self._unsupported(
                output, source_file, line, line_number,
                "Requirement files are nested too deeply.",
            )
            return

        target = (base_dir / reference).resolve()
        if not target.is_relative_to(self.root_dir):
            self._unsupported(
                output, source_file, line, line_number,
                "Included requirement file is outside the project directory.",
            )
            return
        if target in self.visited:
            output.warnings.append(
                f"{source_file}: '{reference}' was already included and was skipped."
            )
            return

        include_source = posixpath.normpath(
            posixpath.join(
                posixpath.dirname(source_file), reference.replace("\\", "/")
            )
        )
        try:
            text = read_manifest_text(target)
        except (OSError, UnicodeDecodeError) as exc:
            output.errors.append(
                f"{source_file}: could not read included file '{reference}': {exc}"
            )
            return

        self.visited.add(target)
        output.included_files.append(include_source)
        self.read(logical_lines(text), include_source, target.parent, output, depth + 1)

    # -- requirements ------------------------------------------------------

    def _handle_requirement(
        self,
        requirement_text: str,
        raw_entry: str,
        line_number: int | None,
        source_file: str,
        output: ManifestParseOutput,
        *,
        editable: bool = False,
    ) -> None:
        metadata: dict[str, ScalarMetadata] = {}
        if line_number is not None:
            metadata["line_number"] = line_number
        if editable:
            metadata["editable"] = True

        option_match = _REQUIREMENT_OPTION.search(requirement_text)
        if option_match is not None:
            options = requirement_text[option_match.start():]
            requirement_text = requirement_text[: option_match.start()].strip()
            if "--hash" in options:
                metadata["hashes"] = options.count("--hash")

        if editable or _is_direct_reference(requirement_text):
            dependency = self._from_reference(
                requirement_text, raw_entry, source_file, metadata
            )
            if dependency is None:
                self._unsupported(
                    output, source_file, raw_entry, line_number,
                    "Direct URL or path requirement does not name its package "
                    "(add '#egg=<name>' or use 'name @ url').",
                )
                return
            output.dependencies.append(dependency)
            return

        try:
            requirement = Requirement(requirement_text)
        except InvalidRequirement as exc:
            self._unsupported(
                output, source_file, raw_entry, line_number,
                f"Invalid requirement: {str(exc).splitlines()[0]}",
            )
            return

        source_type = DependencySourceType.REGISTRY
        if requirement.url:
            source_type = _classify_reference(requirement.url)
            metadata["url"] = requirement.url

        output.dependencies.append(
            Dependency(
                normalized_name=requirement.name,
                original_name=requirement.name,
                package_manager=PackageManager.PIP,
                version_specifier=str(requirement.specifier) or None,
                source_file=source_file,
                raw_manifest_entry=raw_entry,
                source_type=source_type,
                environment_marker=str(requirement.marker)
                if requirement.marker
                else None,
                extras=sorted(requirement.extras),
                additional_metadata=metadata,
            )
        )

    def _from_reference(
        self,
        text: str,
        raw_entry: str,
        source_file: str,
        metadata: dict[str, ScalarMetadata],
    ) -> Dependency | None:
        marker: str | None = None
        separator = _MARKER_SEPARATOR.search(text)
        if separator is not None:
            marker = text[separator.end():].strip() or None
            text = text[: separator.start()].strip()

        name: str | None = None
        version_specifier: str | None = None
        egg = _EGG_FRAGMENT.search(text)
        if egg is not None:
            name = egg.group(1)
        else:
            archive = _name_from_archive(text)
            if archive is not None:
                name, version = archive
                version_specifier = f"=={version}" if version else None
        if name is None:
            return None

        metadata["url" if _is_url(text) else "path"] = text
        return Dependency(
            normalized_name=name,
            original_name=name,
            package_manager=PackageManager.PIP,
            version_specifier=version_specifier,
            source_file=source_file,
            raw_manifest_entry=raw_entry,
            source_type=_classify_reference(text),
            environment_marker=marker,
            additional_metadata=metadata,
        )

    # -- helpers -----------------------------------------------------------

    @staticmethod
    def _unsupported(
        output: ManifestParseOutput,
        source_file: str,
        raw_entry: str,
        line_number: int | None,
        reason: str,
    ) -> None:
        output.unsupported_entries.append(
            UnsupportedManifestEntry(
                source_file=source_file,
                raw_manifest_entry=raw_entry,
                reason=reason,
                line_number=line_number,
            )
        )

    def finalize(
        self,
        output: ManifestParseOutput,
        extra_metadata: dict[str, ScalarMetadata] | None = None,
    ) -> None:
        """Attach index options and normalize every collected dependency."""
        index_metadata: dict[str, ScalarMetadata] = {}
        if self.index_url:
            index_metadata["index_url"] = self.index_url
        if self.extra_index_urls:
            index_metadata["extra_index_urls"] = " ".join(self.extra_index_urls)
        if self.find_links:
            index_metadata["find_links"] = " ".join(self.find_links)

        finalized: list[Dependency] = []
        for dependency in output.dependencies:
            metadata = dict(extra_metadata or {})
            if dependency.source_type is DependencySourceType.REGISTRY:
                metadata.update(index_metadata)
            metadata.update(dependency.additional_metadata)
            finalized.append(
                normalize_dependency(
                    dependency.model_copy(update={"additional_metadata": metadata})
                )
            )
        output.dependencies = finalized


def parse_requirement_lines(
    lines: Iterable[LogicalLine],
    *,
    source_file: str,
    base_dir: Path | None = None,
    root_dir: Path | None = None,
    extra_metadata: dict[str, ScalarMetadata] | None = None,
    origin: Path | None = None,
) -> ManifestParseOutput:
    """Parse already-split pip requirement lines (shared with environment.yml).

    ``base_dir`` resolves ``-r`` includes; includes must stay inside
    ``root_dir`` (defaults to ``base_dir``). Without a directory, includes are
    reported as unsupported. ``origin`` is the file the lines came from, so an
    include cycle back to it is skipped.
    """
    reader = _RequirementsReader(root_dir or base_dir)
    if origin is not None:
        reader.visited.add(Path(origin).resolve())
    output = ManifestParseOutput(source_file=source_file)
    reader.read(lines, source_file, base_dir, output)
    reader.finalize(output, extra_metadata)
    return output


def parse_requirements_text(
    text: str,
    source_file: str = "requirements.txt",
    *,
    base_dir: Path | None = None,
    root_dir: Path | None = None,
    origin: Path | None = None,
) -> ManifestParseOutput:
    """Parse requirements.txt content supplied as a string."""
    return parse_requirement_lines(
        logical_lines(text),
        source_file=source_file,
        base_dir=base_dir,
        root_dir=root_dir,
        origin=origin,
    )


def parse_requirement_text(raw_entry: str, *, source_file: str) -> Dependency:
    """Parse one PEP 508 declaration through the shared requirements reader."""
    output = parse_requirements_text(raw_entry, source_file)
    if len(output.dependencies) != 1 or output.unsupported_entries:
        reason = (
            output.unsupported_entries[0].reason
            if output.unsupported_entries
            else "Expected exactly one PEP 508 requirement."
        )
        raise ValueError(reason)
    return output.dependencies[0]


def parse_requirements_file(
    path: Path,
    source_file: str | None = None,
    *,
    root_dir: Path | None = None,
) -> ManifestParseOutput:
    """Parse a requirements.txt file, following ``-r`` includes on disk.

    Read or decode failures are reported on the output with ``fatal=True``
    rather than raised.
    """
    path = Path(path)
    source_file = source_file or path.name
    try:
        text = read_manifest_text(path)
    except (OSError, UnicodeDecodeError) as exc:
        return ManifestParseOutput(
            source_file=source_file,
            errors=[f"{source_file}: could not read manifest: {exc}"],
            fatal=True,
        )
    return parse_requirements_text(
        text,
        source_file,
        base_dir=path.parent,
        root_dir=root_dir or path.parent,
        origin=path,
    )


def parse_requirements(path: Path) -> list[Dependency]:
    """Parse a requirements.txt file into normalized dependencies.

    Unsupported lines are skipped here; use :func:`parse_requirements_file`
    to inspect them. Raises :class:`ManifestParseError` if the file cannot be
    read.
    """
    output = parse_requirements_file(path)
    if output.fatal:
        raise ManifestParseError("; ".join(output.errors))
    return output.dependencies

"""Dependency normalization boundary shared by manifest parsers.

Normalization makes declarations from different manifests comparable without
changing what was declared: the original name and raw manifest entry are
always preserved on the ``Dependency``.
"""

import re

from packaging.specifiers import InvalidSpecifier, SpecifierSet
from packaging.utils import canonicalize_name
from packaging.version import InvalidVersion, Version

from accelguard.models import Dependency, PackageManager

_WHITESPACE = re.compile(r"\s+")
_CONDA_OPERATOR = re.compile(r"^(==|=|>=|<=|!=|~=|>|<)")


def normalize_package_name(name: str, package_manager: PackageManager) -> str:
    """Return the comparable form of a package name.

    pip names follow PEP 503 (lowercase, runs of ``-``, ``_`` and ``.``
    collapsed to ``-``). Conda names are case-insensitive but ``_`` and ``-``
    are distinct, so they are only lowercased.
    """
    name = name.strip()
    if package_manager is PackageManager.PIP:
        return canonicalize_name(name)
    return name.lower()


def normalize_version_specifier(
    specifier: str | None,
    package_manager: PackageManager,
) -> str | None:
    """Return a canonical specifier string, or ``None`` when unconstrained."""
    if specifier is None:
        return None
    compact = _WHITESPACE.sub("", specifier)
    if not compact:
        return None
    if package_manager is PackageManager.PIP:
        try:
            # SpecifierSet orders clauses deterministically.
            return str(SpecifierSet(compact)) or None
        except InvalidSpecifier:
            return compact
    return compact


def extract_pinned_version(
    specifier: str | None,
    package_manager: PackageManager = PackageManager.PIP,
) -> str | None:
    """Return the exact version a specifier pins, if it pins exactly one.

    ``==2.5.0`` pins ``2.5.0``; ``>=2.5``, ``==2.*`` and multi-clause ranges
    do not. For conda, a bare version without an operator (``1.26.0``) is an
    exact match, while ``=1.26`` is fuzzy (``1.26.*``) and is not a pin.
    """
    if not specifier:
        return None
    spec = specifier.strip()
    if "," in spec or "|" in spec or "*" in spec:
        return None
    for operator in ("===", "=="):
        if spec.startswith(operator):
            version = spec[len(operator):].strip()
            return version or None
    if package_manager is PackageManager.CONDA and not _CONDA_OPERATOR.match(spec):
        return spec
    return None


def conda_version_to_pep440(specifier: str | None) -> str | None:
    """Translate a conda version constraint into PEP 440 form where possible.

    ``=3.11`` (fuzzy) becomes ``==3.11.*`` and a bare ``3.11.4`` becomes
    ``==3.11.4``. Constraints using ``|`` alternatives are returned unchanged.
    """
    if not specifier:
        return None
    compact = _WHITESPACE.sub("", specifier)
    if "|" in compact:
        return compact
    clauses: list[str] = []
    for clause in filter(None, compact.split(",")):
        if clause.startswith("==") or clause[:2] in (">=", "<=", "!=", "~="):
            clauses.append(clause)
        elif clause[:1] in ("<", ">"):
            clauses.append(clause)
        elif clause.startswith("="):
            version = clause[1:]
            clauses.append(f"=={version}" if version.endswith("*") else f"=={version}.*")
        else:
            clauses.append(f"=={clause}")
    return ",".join(clauses) or None


def _version_metadata(pinned_version: str) -> dict[str, str]:
    """Split a pinned version into base and local parts (e.g. ``+rocm6.2``)."""
    try:
        version = Version(pinned_version)
    except InvalidVersion:
        return {}
    metadata = {"base_version": version.base_version}
    if version.local:
        metadata["local_version"] = version.local
    return metadata


def normalize_dependency(dependency: Dependency) -> Dependency:
    """Normalize a declaration consistently; the operation is idempotent.

    The normalized name and specifier are rewritten, and when the specifier
    pins one version it is extracted into ``additional_metadata`` as
    ``pinned_version`` (plus ``base_version`` and ``local_version`` when the
    version parses, so build tags such as ``+cu121`` or ``+rocm6.2`` remain
    visible to compatibility rules).
    """
    manager = dependency.package_manager
    specifier = normalize_version_specifier(dependency.version_specifier, manager)

    metadata = dict(dependency.additional_metadata)
    for key in ("pinned_version", "base_version", "local_version"):
        metadata.pop(key, None)
    pinned = extract_pinned_version(specifier, manager)
    if pinned is not None:
        metadata["pinned_version"] = pinned
        metadata.update(_version_metadata(pinned))

    extras = sorted({canonicalize_name(extra) for extra in dependency.extras})
    marker = (dependency.environment_marker or "").strip() or None

    return Dependency.model_validate(
        {
            **dependency.model_dump(),
            "normalized_name": normalize_package_name(
                dependency.original_name, manager
            ),
            "version_specifier": specifier,
            "environment_marker": marker,
            "extras": extras,
            "additional_metadata": metadata,
        }
    )

# Data contracts

These Pydantic models define the public contract for future manifest analysis.
They validate and serialize data only; they do not parse manifests, detect
hardware, evaluate compatibility, or calculate risk.

## Project and dependency inputs

`ProjectProfile` describes a project with `project_id`, `project_name`,
`source_manifests`, normalized `dependencies`, an optional
`python_requirement`, optional `parser_status`, `warnings`, and `errors`.
`parser_status` is unset until a parse attempt reports `success`, `partial`, or
`failed`.

Each `Dependency` retains both `normalized_name` and `original_name`, along
with its `package_manager` (`pip` or `conda`), optional version specifier,
`source_file`, and required `raw_manifest_entry`. `source_type` is one of
`registry`, `git`, `local`, or `other`. Environment markers, platform
selectors, extras, and additional scalar metadata are preserved when supplied.
The model does not normalize names or interpret unsupported manifest syntax.

`ParseResult` records `success`, `partial`, or `failed`, an optional
`project_profile`, warnings and errors, and separate non-negative
`parsed_count` and `unsupported_count` values. Unsupported raw entries are
retained with their source and reason, and the count must match those records.
A successful result cannot claim unsupported entries; use `partial` when some
entries were not understood. When set, the profile's `parser_status` must
match the parse result.

## Hardware target

`HardwareProfile` represents one requested target with `target_id` and `name`.
Operating system, OS version, architecture, vendor, device type/name, compute
backend, driver/runtime/Python versions, framework versions, and `preset_id`
are optional. Missing facts remain `None`; no driver or runtime values are
inferred by the model.

`provenance` maps profile fields to `ProvenanceRecord` values, while
`completeness` separately records a `complete`, `partial`, or `unknown` state
and known/missing field lists. A provenance record has a source and optional
observation time and note. Neither field represents verification.

## Findings and analysis

`Finding` includes finding and rule IDs, a category, controlled severity
(`info`, `low`, `medium`, `high`, `critical`, or `unknown`), primary
`evidence_type`, message, structured `EvidenceItem` records, an optional
recommendation, qualitative confidence (`low`, `medium`, `high`, or `unknown`),
and affected dependency names. Confidence defaults to `unknown`; evidence has
an explicit source.

`AnalysisResult` describes one target by `analysis_id` and `target_id`. It has
independent verdict (`compatible`, `incompatible`, `needs_validation`, or
`insufficient_information`) and risk level (`low`, `medium`, `high`, or
`critical`), plus findings, recommendations, analysis metadata, and a distinct
`validation_status` (`not_run`, `passed`, `partial`, `failed`, or
`not_applicable`). No numerical compatibility percentage is defined.

## Relationships and compatibility

`ProjectProfile.dependencies` contains `Dependency` records.
`ParseResult.project_profile` is optional so failures can be represented
without fabricating a profile. `AnalysisResult.target_id` references an
individual `HardwareProfile`; callers may hold multiple target results for a
multi-target request.

## Curated compatibility knowledge

The bundled compatibility records preserve source-backed facts and their
limitations. `version_constraints` and `python_constraints` contain free-text
evidence notes; these strings are not parsed or machine-evaluated compatibility
rules. `wheel_tags`, `validated_releases`, and `distribution_channels` keep
different kinds of version and delivery evidence separate. `evidence_status`
describes how complete the cited evidence is, independently of
`support_status`. Structured conditions and executable compatibility rules
belong to a later analysis-engine milestone.

A `supported` status reflects only the scope of the cited evidence, such as a
documented installation option. It does not imply universal GPU, operating
system, or workload compatibility. General compatibility facts, release- and
platform-specific requirements, architecture build mechanisms, and unknown
pairings remain distinct. `source_scope` records which documentation context a
fact applies to; citations do not make a broader claim than the cited source.

`Project` and `HardwareTarget` remain import aliases for `ProjectProfile` and
`HardwareProfile`, respectively. They resolve to the same classes, not
duplicate schemas. The aliases preserve old import names, but not the earlier
field layouts; callers using the previous constructor fields must migrate to
the canonical contract. New code should use the canonical names.

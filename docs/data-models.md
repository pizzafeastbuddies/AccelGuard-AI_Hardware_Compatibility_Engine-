# Planned data models

The initial Pydantic models are typed data contracts, not claims that the
analysis workflow is available. Model fields may evolve as parser and rule
requirements are implemented.

| Model | Current contract |
| --- | --- |
| `Project` | Project name, root path, and explicitly selected manifest paths |
| `Dependency` | Declared package name, version specifier, extras, marker, and source |
| `HardwareTarget` | User-selected target facts, runtime versions, and custom overrides |
| `Finding` | Rule identifier, title, severity, summary, evidence, and optional recommendation |
| `AnalysisResult` | Project, requested targets, and findings |

Dependency declarations represent manifest evidence, not installed or solved
versions. Missing information must remain distinguishable from a known
compatible value. Findings are intended to carry the evidence supporting a
rule outcome; an absence of evidence must not be presented as compatibility.

The library API is typed to accept a `Project` and a list of `HardwareTarget`
values; the CLI is planned to use that same boundary. Result generation, risk
fields, and JSON reporting are not implemented.

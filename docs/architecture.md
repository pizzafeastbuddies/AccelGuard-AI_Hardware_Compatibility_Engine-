# Python engine architecture

## Status and system boundary

The Python package in `src/accelguard` provides a CLI transport boundary and
static parsing for `requirements.txt`, PEP 621 dependency declarations in
`pyproject.toml`, and Conda `environment.yml` files. It does not install
dependencies, apply constraints, fetch remote files, or execute project code.
The project parser follows local requirements includes only when they remain
inside the project root; the inline CLI request accepts one manifest and cannot
resolve includes. Compatibility rules, curated compatibility records, and risk
assessment are not implemented; the analyzer therefore returns
`insufficient_information` until those layers are available.

The legacy `/api/analyze` endpoint continues to use the TypeScript prototype
engine. The separate Python workflow is called by the web UI through this
request path:

`React frontend → Express /api/python/analyze route → Python subprocess service → AccelGuard CLI/API → analysis result → Express response → frontend`

The CLI validates the request, dispatches to a supported static manifest
parser, and serializes the current analysis result. Compatibility rule
evaluation and risk assessment are not implemented; results therefore remain
`insufficient_information` with `risk_level: null` and
`risk_assessment: "not_performed"`.

## Planned data flow

1. A caller supplies the versioned CLI request with one manifest's text
   embedded directly; no project root or manifest include paths are followed.
2. The parser layer turns manifest declarations into normalized dependency
   records. It does not install packages or solve an environment.
3. The Pydantic model layer represents `ProjectProfile` and normalized
   `Dependency` records, requested `HardwareProfile` targets, evidence-bearing
   `Finding` objects, and parse/analysis results. `ParseResult` distinguishes
   successful, partial, and failed parsing; `AnalysisResult` is per target.
4. Hardware presets and user-provided overrides describe requested targets;
   they are not discovered from the machine.
5. The core analyzer currently preserves uncertainty and records that no rules
   or risk assessment were run. Deterministic compatibility rules and
   multi-target comparison remain future work.
6. The reporting layer exposes JSON result and versioned CLI transport output.

The CLI, request validation, manifest parsing, and JSON transport serialization
are implemented. Hardware target management, compatibility evaluation, risk
calculation, and multi-target comparison remain unimplemented.

## Module responsibilities

- `api.py`: stable Python library entry point.
- `cli.py`: Typer application entry point; `analyze --input` emits the
  versioned JSON response used by Express.
- `models/`: Pydantic contracts shared by layer boundaries.
- `parsers/`: static supported-manifest readers and common normalization.
- `hardware/`: built-in preset and custom target selection boundaries.
- `core/`: analysis orchestration; rule evaluation, risk, and comparison remain
  unimplemented.
- `reporting/`: structured result and transport serialization.

Dependencies flow inward to the models. The models do not import parsers,
hardware, core, or reporting modules, which keeps the layer graph acyclic.

## Runtime and supported platforms

Python 3.11 or later is required. The package is designed for Linux, Windows,
and macOS using static manifest inputs. No operating-system-specific hardware
enumeration is part of this design.

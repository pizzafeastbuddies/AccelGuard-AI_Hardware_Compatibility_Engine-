# Python engine architecture

## Status and system boundary

The Python package in `src/accelguard` is a foundation, not a working analysis
engine. It establishes module boundaries, type contracts, and public entry
points. Its parser, target-selection, rule-evaluation, risk, comparison, and
reporting functions intentionally raise `NotImplementedError`.

The existing React/TypeScript/Express application remains intact and continues
to use its own TypeScript prototype engine. The Python package is not currently
called by the web UI or Express server. The Python engine is intended to become
the single source of analysis truth; a future API service such as FastAPI may
wrap its Python library interface without duplicating analysis logic.

## Planned data flow

1. A caller supplies an explicit project root and one or more supported
   manifests: `requirements.txt` or `environment.yml`.
2. The parser layer turns manifest declarations into normalized dependency
   records. It does not install packages or solve an environment.
3. The Pydantic model layer represents `ProjectProfile` and normalized
   `Dependency` records, requested `HardwareProfile` targets, evidence-bearing
   `Finding` objects, and parse/analysis results. `ParseResult` distinguishes
   successful, partial, and failed parsing; `AnalysisResult` is per target.
4. Hardware presets and user-provided overrides describe requested targets;
   they are not discovered from the machine.
5. The core analyzer will evaluate deterministic built-in rules, retain
   evidence and unknowns, and later support risk interpretation and
   multi-target comparison.
6. The reporting layer will expose structured JSON output to CLI and library
   callers.

The data contracts and public interfaces exist today. Parsing, target
management, compatibility evaluation, risk calculation, comparison, and
report generation remain unimplemented.

## Module responsibilities

- `api.py`: stable Python library entry point.
- `cli.py`: Typer application entry point.
- `models/`: Pydantic contracts shared by layer boundaries.
- `parsers/`: supported manifest readers and common normalization boundary.
- `hardware/`: built-in preset and custom target selection boundaries.
- `core/`: analysis orchestration, deterministic rules, risk, and comparison.
- `reporting/`: structured output boundary.

Dependencies flow inward to the models. The models do not import parsers,
hardware, core, or reporting modules, which keeps the layer graph acyclic.

## Runtime and supported platforms

Python 3.11 or later is required. The package is designed for Linux, Windows,
and macOS using static manifest inputs. No operating-system-specific hardware
enumeration is part of this design.

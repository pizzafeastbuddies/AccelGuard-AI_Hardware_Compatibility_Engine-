# Python analysis limitations

The CLI validates requests and parses manifest text, but the following engine
capabilities are not implemented:

- Dependency resolution or a full Conda solver.
- Hardware detection, GPU enumeration, or runtime probing.
- Curated compatibility records, compatibility rule evaluation, or findings.
- Risk scoring or multi-target comparison.
- Hardware target preset selection.
- GPU execution, compilation, benchmarking, or execution validation.

Until compatibility records and rules are available, analysis returns
`insufficient_information` and emits no compatibility findings. An unassessed
risk is represented by `risk_level: null` together with
`analysis_metadata.risk_assessment: "not_performed"`; the UI displays this as
"Not assessed". A categorical risk level is provided only when an assessment
has actually been performed.

The requested target platforms are Linux, Windows, and macOS, with Python
3.11+. Supported static inputs are `requirements.txt`, PEP 621 dependencies
from `pyproject.toml`, and Conda `environment.yml`. The inline CLI accepts one
manifest and cannot resolve relative includes; the project parser follows
requirements includes only when they remain inside the project root. Project
code is never executed. The existing TypeScript analysis endpoint remains
separate from the Python endpoint.

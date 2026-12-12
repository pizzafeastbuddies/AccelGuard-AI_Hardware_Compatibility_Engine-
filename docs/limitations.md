# V1 foundation limitations

This milestone establishes package structure and configuration only. It does
not implement:

- Parsing `requirements.txt` or `environment.yml`.
- Dependency resolution or a full Conda solver.
- Hardware detection, GPU enumeration, or runtime probing.
- Compatibility rule evaluation or evidence generation.
- Risk scoring or multi-target comparison.
- JSON report generation or working analysis commands in the CLI/library.
- FastAPI, Express integration, or frontend integration.
- GPU execution, compilation, benchmarking, or execution validation.

Analysis is intended to be static and manifest-based. The engine must never
execute arbitrary project code. A compatibility assessment cannot guarantee
that a workload will execute successfully, and this foundation makes no such
guarantee.

The requested target platforms are Linux, Windows, and macOS, with Python
3.11+. Supported manifest inputs are planned to be `requirements.txt` and
`environment.yml`. The existing Node/React/TypeScript/Express application is
preserved as a separate prototype; it is not backed by this Python package yet.

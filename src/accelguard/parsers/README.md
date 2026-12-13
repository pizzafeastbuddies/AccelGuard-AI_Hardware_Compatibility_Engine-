# `accelguard.parsers`

Static manifest parsing for the AccelGuard Python engine. This package turns
`requirements.txt` and `environment.yml` manifests into normalized
`Dependency` records, then builds the `ProjectProfile` and `ParseResult`
contracts defined in `accelguard.models`.

Parsing is **static**: nothing is installed, no environment is solved, no
remote file is fetched, and no project code is executed. Lines the parser
cannot model are kept as `UnsupportedManifestEntry` records, with a line
number and a reason. They are never silently dropped.

## Data flow

```
project folder ──scan_project()──► manifest paths
                                         │
               parse_requirements_file() / parse_environment_yml_file()
                                         │  (each line → Dependency → normalize_dependency())
                                         ▼
                              ManifestParseOutput (one per manifest)
                                         │
                              build_parse_result()
                                         ▼
                     ParseResult  ──►  ProjectProfile (unless failed)

JSON request ──parse_analysis_request()──► ParseResult + HardwareProfile
```

## Modules

| File | Responsibility |
|---|---|
| `requirements.py` | Parses pip `requirements.txt` files and lines. |
| `environment_yml.py` | Parses Conda `environment.yml` files, including the nested `pip:` section. |
| `normalizer.py` | Normalizes names and version specifiers and extracts pinned versions. |
| `project.py` | Detects manifests in a project and builds `ProjectProfile` / `ParseResult`. |
| `request.py` | Validates the schema 1.0 JSON analysis request. |
| `base.py` | Shared `ManifestParseOutput` container, `ManifestParseError`, and file reading. |

Everything listed under "Public functions" is re-exported from
`accelguard.parsers`, except `conda_version_to_pep440` and
`resolve_manifest_type`. Import those from `accelguard.parsers.normalizer` and
`accelguard.parsers.project`.

## Public functions

### Manifest parsers

Each parser comes in three forms:

| Function | Input | Returns |
|---|---|---|
| `parse_requirements(path)` | file path | `list[Dependency]`; raises `ManifestParseError` if the file can't be read |
| `parse_requirements_file(path, source_file=None, *, root_dir=None)` | file path | `ManifestParseOutput` with dependencies, unsupported entries, warnings and errors |
| `parse_requirements_text(text, source_file="requirements.txt", ...)` | string | `ManifestParseOutput` |
| `parse_environment_yml(path)` | file path | `list[Dependency]`; raises `ManifestParseError` on unreadable or invalid YAML |
| `parse_environment_yml_file(path, source_file=None, *, root_dir=None)` | file path | `ManifestParseOutput` |
| `parse_environment_yml_text(text, source_file="environment.yml", ...)` | string | `ManifestParseOutput` |

The short forms (`parse_requirements`, `parse_environment_yml`) keep the
original foundation signatures. Use the `_file` / `_text` forms when you need
the unsupported entries and diagnostics.

### Normalization (`normalizer.py`)

| Function | Purpose |
|---|---|
| `normalize_dependency(dependency)` | Returns a normalized copy of a `Dependency`. Running it twice gives the same result. |
| `normalize_package_name(name, package_manager)` | pip: PEP 503 (`Torch_Vision` → `torch-vision`). Conda: lowercase only, because `_` and `-` are distinct conda names. |
| `normalize_version_specifier(spec, package_manager)` | Removes whitespace. For pip, also sorts clauses into a canonical order (`>=0.20,<0.21` → `<0.21,>=0.20`). |
| `extract_pinned_version(spec, package_manager)` | Returns the exact version for `==X` (and a bare conda `X`); `None` for ranges, wildcards and conda's fuzzy `=X`. |
| `conda_version_to_pep440(spec)` | Translates conda syntax to PEP 440 (`=3.11` → `==3.11.*`, `3.11.4` → `==3.11.4`). Used for `python_requirement`. |

When a version is pinned, `normalize_dependency` writes these keys into
`additional_metadata`:

- `pinned_version`, e.g. `2.5.0+rocm6.2`
- `base_version`, e.g. `2.5.0`
- `local_version`, e.g. `rocm6.2` or `cu121`, only when present. This build
  tag is the main hardware signal for PyTorch wheels.

### Project scanning and result building (`project.py`)

| Function | Purpose |
|---|---|
| `scan_project(root)` | Finds `requirements*.txt`, `environment.yml` / `environment.yaml` in the root and `*.txt` in a `requirements/` folder. Constraint files with names such as `constraints.txt` or `constraints-*.txt` are excluded. It does not recurse, so virtual environments are never scanned. Symlinks resolving outside the project are excluded. Raises `NotADirectoryError`. |
| `parse_project(root, *, manifests=None, project_id=None, project_name=None)` | Scans (or uses the given manifests), parses them, and returns a `ParseResult`. |
| `parse_manifest_text(text, manifest_type, *, project_id=None, project_name=None)` | Parses inline manifest content, e.g. from an API request. |
| `parse_manifest_file(path, *, root=None, manifest_type=None)` | Parses one manifest; `source_file` is recorded relative to `root`. |
| `build_parse_result(outputs, *, project_id=None, project_name=None)` | Merges `ManifestParseOutput`s into a `ParseResult` and its `ProjectProfile`. |
| `detect_manifest_type(path)` / `resolve_manifest_type(name)` | Map a filename or a declared type to `requirements.txt` / `environment.yml`. |

**Parse status rules** (`build_parse_result`):

| Status | When | `project_profile` |
|---|---|---|
| `success` | Every entry was understood. An empty manifest is also `success`, with a warning. | set |
| `partial` | Some entries were unsupported, or some manifests could not be read. | set |
| `failed` | Nothing could be parsed and there were errors or unsupported entries, or no manifest was found. | `None` |

`ProjectProfile.parser_status` always equals `ParseResult.status`, and
`unsupported_count` always equals `len(unsupported_entries)`. The model
validators enforce both.

Other behaviour:

- `project_id` defaults to a slug of the project name (`ml_project` → `ml-project`).
- `project_name` precedence is: an explicit `project_name` argument/request
  field, then the project folder name for `parse_project()`, then `name:`
  in `environment.yml`, or `Unnamed project` for inline parsing.
- `python_requirement` comes from the conda `python` dependency, converted to PEP 440.
- A manifest that another manifest pulls in with `-r` is counted only once.
- A warning is added when the same package is declared with different
  constraints across manifests, e.g. conda `numpy>=1.25,<2` and pip `numpy>=1.26`.

### Request parsing (`request.py`)

`parse_analysis_request(payload)` accepts a dict, JSON string or bytes:

```json
{
  "schema_version": "1.0",
  "project": {
    "project_id": "project-001",
    "project_name": "My PyTorch Project",
    "manifest_type": "requirements.txt",
    "requirements_text": "torch==2.5.0"
  },
  "hardware": {
    "target_id": "gpu-001",
    "name": "NVIDIA GPU",
    "vendor": "NVIDIA",
    "compute_backend": "CUDA"
  }
}
```

It returns an `AnalysisRequest(schema_version, parse_result, hardware)`.

- **Manifest content field:** `requirements_text` for `requirements.txt` and
  `environment_text` for `environment.yml`. `manifest_text` is accepted for
  either.
- **Structural problems raise `AnalysisRequestError`:** an unsupported
  `schema_version`, a missing field, an unknown `manifest_type`, or an invalid
  `hardware` object.
- **Problems inside the manifest do not raise:** they are reported on
  `parse_result` as `partial` or `failed`.

## Supported syntax

### `requirements.txt`

| Syntax | Handling |
|---|---|
| `# comments`, blank lines, `\` continuations | Handled the same way pip does. |
| `pkg`, `pkg==1.0`, `pkg>=1,<2`, `pkg~=2.31` | `source_type=registry` |
| `pkg[extra1,extra2]` | `extras` (normalized, sorted) |
| `pkg ; sys_platform == "linux"` | `environment_marker` |
| `pkg @ git+https://...` | `source_type=git`, `additional_metadata.url` |
| `-e git+https://...#egg=name` | `source_type=git`, `editable=True` |
| `./dist/pkg-1.0-py3-none-any.whl`, `https://.../pkg-1.0-....whl` | Name and version read from the wheel or sdist filename (`local` / `other`). |
| `--hash=sha256:...` (per line) | Removed from the line; the count is stored as `additional_metadata.hashes`. |
| `-i` / `--index-url`, `--extra-index-url`, `-f` / `--find-links` | Stored on registry dependencies as `index_url`, `extra_index_urls`, `find_links`. A ROCm or CUDA wheel index shows up here. |
| `-r other.txt` | Followed from disk. It must stay inside the project folder and is protected against include cycles. With inline text, it is unsupported. |
| `-c constraints.txt` | Not evaluated; a warning is added. |
| `--pre`, `--no-binary`, `--trusted-host`, ... | Accepted and ignored. |

**Unsupported**, recorded with a reason:

- a path or URL that doesn't name its package, e.g. `-e .`
- an unknown pip option
- a remote `-r` include
- an invalid requirement

Files are read as UTF-8, or as UTF-16 when there is a byte-order mark.
`pip freeze > requirements.txt` in Windows PowerShell 5.1 writes UTF-16.

### `environment.yml`

| Syntax | Handling |
|---|---|
| `numpy`, `numpy>=1.25,<2`, `numpy >=1.25` | Conda dependency with `version_specifier` as written. |
| `python=3.11` | Fuzzy conda version (not a pin); also sets `python_requirement` to `==3.11.*`. |
| `cudatoolkit 11.8.0 h6a678d5_0` | Version `11.8.0` (pinned) and `build` metadata. |
| `pytorch::pytorch=2.5.0=py3.11_cuda12.1*` | `channel`, version and `build` metadata. The build string carries the CUDA/ROCm variant. |
| `channels:` list | Stored as `environment_channels` on conda dependencies. |
| `- pip:` section | Parsed with the `requirements.txt` rules; dependencies get `section: pip`. |

**Unsupported:** bracketed match specs (`scipy[version='>=1.0']`) and unknown
entry shapes. Invalid YAML, or a top level that isn't a mapping, makes the
manifest fail.

## Metadata reference

Keys that may appear in `Dependency.additional_metadata`:

| Key | Source |
|---|---|
| `line_number` | Line of the entry in its manifest. |
| `section` | `conda` or `pip`, for `environment.yml` entries. |
| `pinned_version`, `base_version`, `local_version` | Version extraction. |
| `url`, `path`, `editable`, `hashes` | Direct references and per-line options. |
| `index_url`, `extra_index_urls`, `find_links` | pip index options. |
| `channel`, `build`, `environment_channels` | Conda match specs and channels. |

## Usage

```python
from accelguard.parsers import parse_project, parse_analysis_request

result = parse_project("examples")
print(result.status, result.parsed_count, result.unsupported_count)
for dep in result.project_profile.dependencies:
    print(dep.normalized_name, dep.version_specifier, dep.source_file)

request = parse_analysis_request({
    "schema_version": "1.0",
    "project": {"project_id": "p1", "project_name": "Demo",
                "manifest_type": "requirements.txt",
                "requirements_text": "torch==2.5.0+rocm6.2"},
    "hardware": {"target_id": "gpu-001", "name": "AMD GPU", "vendor": "AMD"},
})
print(request.parse_result.project_profile.dependencies[0].additional_metadata)
# {'line_number': 1, 'pinned_version': '2.5.0+rocm6.2', 'base_version': '2.5.0', 'local_version': 'rocm6.2'}
```

## Testing

Run every command from the repository root.

### One-time setup

Windows (PowerShell):

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
```

macOS / Linux:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -e ".[dev]"
```

On macOS / Linux, use `.venv/bin/python` wherever the commands below say
`.\.venv\Scripts\python.exe`. Python 3.11 or later is required.

### Automated tests

```powershell
.\.venv\Scripts\python.exe -m pytest tests/unit/test_parsers.py -v
```

To run the whole suite, including the model and reporting tests:

```powershell
.\.venv\Scripts\python.exe -m pytest
```

`tests/unit/test_parsers.py` covers:

| Area | What is checked |
|---|---|
| Normalizer | PEP 503 and conda names, canonical specifiers, pinned / base / local version extraction, conda → PEP 440, idempotence |
| requirements.txt | Comments, continuations, `--hash`, markers, extras, `name @ url`, index options, wheel / egg references, unsupported lines with reasons, `-r` includes (inside the project only, cycle-safe), UTF-16 files, missing files |
| environment.yml | Conda match specs, channels, builds, `pip:` section, line numbers, `python_requirement`, malformed YAML |
| Project | Manifest detection, `scan_project`, the full `sample_project` fixture, success / partial / failed status rules |
| Request | The example request (as dict, JSON string and bytes), `environment_text`, and each malformed-request error |

The tests use the fixture project in `tests/fixtures/sample_project/`, which
is described in `tests/fixtures/README.md`. Edge cases that need files on
disk create them in pytest's temporary folder.

### Manual checks

**1. Parse the sample project.**

```powershell
@'
from accelguard.parsers import parse_project
r = parse_project("tests/fixtures/sample_project")
p = r.project_profile
print(r.status, "parsed:", r.parsed_count, "unsupported:", r.unsupported_count)
print("manifests:", p.source_manifests, "python:", p.python_requirement)
for d in p.dependencies:
    print(" ", d.package_manager.value, d.normalized_name, d.version_specifier, d.source_file)
for u in r.unsupported_entries:
    print("  UNSUPPORTED", u.source_file, "line", u.line_number, repr(u.raw_manifest_entry), "->", u.reason)
print("warnings:", r.warnings)
'@ | .\.venv\Scripts\python.exe -
```

Expected:
- Status `partial`, 10 dependencies, and 2 unsupported entries (`-e .` and
  `scipy[version='>=1.0']`).
- Python requirement `==3.11.*`.
- One warning that `numpy` has different constraints in conda and pip.
- `torch` has `local_version: rocm6.2` in its `additional_metadata`. Add
  `d.additional_metadata` to the print line to see it.

**2. Parse your own project.** Replace the path in step 1 with your project
folder, for example
`parse_project(r"C:\path\to\your_project")`. Only `requirements*.txt`,
`requirements/*.txt`, `pyproject.toml`, and `environment.yml` /
`environment.yaml` in that folder are read.

**3. Parse the example API request.**

```powershell
@'
from accelguard.parsers import parse_analysis_request
req = parse_analysis_request({
    "schema_version": "1.0",
    "project": {"project_id": "project-001", "project_name": "My PyTorch Project",
                "manifest_type": "requirements.txt", "requirements_text": "torch==2.5.0"},
    "hardware": {"target_id": "gpu-001", "name": "NVIDIA GPU",
                 "vendor": "NVIDIA", "compute_backend": "CUDA"},
})
print(req.parse_result.status)
print(req.parse_result.project_profile.dependencies[0].model_dump(mode="json"))
print(req.hardware.model_dump(mode="json", exclude_defaults=True))
'@ | .\.venv\Scripts\python.exe -
```

Expected: status `success`, one `torch` dependency with
`pinned_version: 2.5.0`, and the `gpu-001` NVIDIA / CUDA target.

**4. Try a bad request.** Change `"schema_version"` to `"2.0"` or remove
`"requirements_text"` in step 3. The call should raise
`AnalysisRequestError` with a message naming the problem.

On macOS / Linux, replace each `@' ... '@ | .\.venv\Scripts\python.exe -`
block with `.venv/bin/python - <<'EOF' ... EOF`.

## Known limitations

- PEP 621 static dependencies in `pyproject.toml` are parsed. Dynamic
  dependencies and Poetry declarations are retained as unsupported entries;
  `setup.py`, `setup.cfg` and `Pipfile` are not parsed.
- Conda and pip names are not aliased: conda `pytorch` and pip `torch` stay
  distinct. Matching them is left to the compatibility rules.
- Constraint files (`-c`) are not applied. Relative requirements includes are
  followed only by `parse_project` and only when they remain inside the project
  root; inline manifest requests cannot resolve includes and report them as
  unsupported.
- Line numbers in `environment.yml` are found by text search. They can be
  missing for flow-style YAML lists such as `[a, b]`.

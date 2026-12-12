# `accelguard.reporting`

Structured JSON report generation for the AccelGuard Python engine. This
package turns an `AnalysisResult` (from `accelguard.models`) into the
versioned JSON envelope that the CLI, library callers and a future API return.

The reporter only serializes. It never computes a verdict, a risk level,
findings or recommendations; those come from the analysis layer (`core/`).

## Report format (schema 1.0)

### Success

```json
{
  "schema_version": "1.0",
  "status": "ok",
  "result": {
    "verdict": "needs_validation",
    "risk": "medium",
    "findings": [],
    "recommendations": []
  }
}
```

| Field | Source in `AnalysisResult` | Values |
|---|---|---|
| `result.verdict` | `verdict` | `compatible`, `incompatible`, `needs_validation`, `insufficient_information` |
| `result.risk` | `risk_level` | `low`, `medium`, `high`, `critical` |
| `result.findings` | `findings` | Each `Finding` serialized in full: IDs, severity, evidence, confidence, affected dependencies. |
| `result.recommendations` | `recommendations` | List of strings. |

`analysis_id`, `target_id`, `analysis_metadata` and `validation_status` are
not part of the envelope. This matches the agreed output contract.

### Error

Used when a request cannot be analysed, for example when the manifest failed
to parse:

```json
{
  "schema_version": "1.0",
  "status": "error",
  "errors": ["Manifest could not be parsed."],
  "unsupported_entries": [
    {
      "source_file": "requirements.txt",
      "raw_manifest_entry": "???",
      "reason": "Invalid requirement: Expected package name at the start of dependency specifier",
      "line_number": 1
    }
  ]
}
```

`unsupported_entries` appears only when a `ParseResult` with unsupported
entries is passed in. The errors from that `ParseResult` are appended to
`errors`, without duplicates.

## Functions (`reporter.py`)

All of these are re-exported from `accelguard.reporting`.

| Function | Returns |
|---|---|
| `build_report(result: AnalysisResult)` | The success envelope as a `dict`. |
| `to_json(result: AnalysisResult, *, indent=2)` | The success envelope as a JSON string. Pass `indent=None` for compact output. |
| `build_error_report(errors, *, parse_result=None)` | The error envelope as a `dict`. |
| `error_to_json(errors, *, parse_result=None, indent=2)` | The error envelope as a JSON string. |

Constants: `REPORT_SCHEMA_VERSION = "1.0"`, `STATUS_OK = "ok"`,
`STATUS_ERROR = "error"`.

Enum values are written as plain strings and non-ASCII text is kept as is
(`ensure_ascii=False`).

## Usage

```python
from accelguard.models import AnalysisResult, RiskLevel, Verdict
from accelguard.parsers import parse_analysis_request, parse_manifest_text
from accelguard.reporting import error_to_json, to_json

request = parse_analysis_request({
    "schema_version": "1.0",
    "project": {"project_id": "project-001", "project_name": "My PyTorch Project",
                "manifest_type": "requirements.txt", "requirements_text": "torch==2.5.0"},
    "hardware": {"target_id": "gpu-001", "name": "NVIDIA GPU",
                 "vendor": "NVIDIA", "compute_backend": "CUDA"},
})

# Until core/ is implemented, the verdict and risk are supplied by hand.
result = AnalysisResult(
    analysis_id="analysis-001",
    target_id=request.hardware.target_id,
    verdict=Verdict.NEEDS_VALIDATION,
    risk_level=RiskLevel.MEDIUM,
)
print(to_json(result))

failed = parse_manifest_text("???", "requirements.txt", project_name="Broken")
print(error_to_json(["Manifest could not be parsed."], parse_result=failed))
```

## Typical flow

```
parse_analysis_request() ──► ParseResult
        │
        ├─ status == "failed" ──► error_to_json(..., parse_result=...)
        │
        └─ otherwise ──► core analysis ──► AnalysisResult ──► to_json()
```

## Testing

Run every command from the repository root. First create the virtual
environment and install the package once, as described in the "One-time
setup" section of `src/accelguard/parsers/README.md`:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
```

On macOS / Linux, use `.venv/bin/python` instead of
`.\.venv\Scripts\python.exe`.

### Automated tests

```powershell
.\.venv\Scripts\python.exe -m pytest tests/unit/test_reporting.py -v
```

`tests/unit/test_reporting.py` checks:

- The example result produces exactly the agreed schema 1.0 output.
- Internal fields (`analysis_id`, `target_id`, `analysis_metadata`,
  `validation_status`) stay out of the envelope.
- Findings are serialized in full and can be loaded back into a `Finding`.
- `indent=None` gives compact output.
- The error envelope, with and without a failed `ParseResult`, including
  unsupported entries and no duplicated messages.

Run `.\.venv\Scripts\python.exe -m pytest` for the whole suite.

### Manual checks

**1. Reproduce the example output.**

```powershell
@'
from accelguard.models import AnalysisResult, RiskLevel, Verdict
from accelguard.reporting import to_json
print(to_json(AnalysisResult(analysis_id="analysis-001", target_id="gpu-001",
                             verdict=Verdict.NEEDS_VALIDATION, risk_level=RiskLevel.MEDIUM)))
'@ | .\.venv\Scripts\python.exe -
```

Expected: exactly the success JSON at the top of this file. Try other
`Verdict` and `RiskLevel` values to see them change in the output.

**2. Produce an error report.**

```powershell
@'
from accelguard.parsers import parse_manifest_text
from accelguard.reporting import error_to_json
failed = parse_manifest_text("???", "requirements.txt", project_name="Broken")
print(failed.status)
print(error_to_json(["Manifest could not be parsed."], parse_result=failed))
'@ | .\.venv\Scripts\python.exe -
```

Expected: `failed`, then the error JSON shown above, with `???` listed as an
unsupported entry on line 1.

**3. Run the full flow.** The "Usage" example above parses the example request
and prints its report. Paste it into a file or a `@' ... '@` block and run it
the same way.

On macOS / Linux, replace each `@' ... '@ | .\.venv\Scripts\python.exe -`
block with `.venv/bin/python - <<'EOF' ... EOF`.

## Not covered yet

- A combined report for several targets: there is one envelope per
  `AnalysisResult`.
- Markdown, HTML or PDF output.

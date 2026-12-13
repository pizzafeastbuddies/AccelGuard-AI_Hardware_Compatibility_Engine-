# Test fixtures

Small, non-sensitive manifest fixtures used by the unit tests.

## `sample_project/`

A project that exercises most parser features in one place. It is used by
`tests/unit/test_parsers.py` and by the manual steps in
`src/accelguard/parsers/README.md`.

| File | What it covers |
|---|---|
| `requirements.txt` | Comments, `--extra-index-url` (ROCm wheel index), a `-r` include, a `+rocm6.2` local version, markers, extras, `name @ git+url`, and an unsupported `-e .` |
| `requirements/base.txt` | Included by `requirements.txt`, so it must not be counted twice |
| `environment.yml` | Conda `python=3.11`, a `channel::name=version=build` spec, a range, an unsupported bracketed spec, and a `pip:` section |

Expected `parse_project()` result: status `partial`, 10 dependencies,
2 unsupported entries, Python requirement `==3.11.*`, and one warning that
`numpy` is declared with different constraints.

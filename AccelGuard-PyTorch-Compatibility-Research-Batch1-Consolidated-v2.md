# AccelGuard — PyTorch Hardware Compatibility Research
### Research Batch 1 · Consolidated Edition

| Field | Value |
|---|---|
| Project | AccelGuard — AI Hardware Compatibility Engine |
| Deliverable | Consolidated compatibility research (Batch 1) |
| Consolidated on | 2026-12-13 |
| Revision | **v2 — 2026-12-13 (final verification pass).** All source URLs filled in; RC1, RC2, RC6 re-assessed; Item 3 and Item 7 gaps closed; see Appendix C (method) and Appendix D (change log) |
| Original research date | 2026-12-12 |
| Owner | AccelGuard Research & Data Team (NVIDIA deep-dive: Zainab Abdul Rehman) |
| Source documents | (1) `hackathon.file.docx` — "AccelGuard – PyTorch Compatibility Research (Research Batch 1)", 12 Dec 2026 · (2) `nvidia_cuda_pytorch_compatibility_research.md` — NVIDIA CUDA + PyTorch deep-dive, 12 Dec 2026 |
| Scope | PyTorch ↔ accelerator backend compatibility across NVIDIA CUDA, AMD ROCm, Intel XPU/oneAPI, Apple MPS |
| Status | Research overview — **not** a guarantee that every listed combination works |

---

## 1. Executive summary

1. **Compatibility is a tuple, not a single switch.** A working GPU configuration is determined jointly by *PyTorch release × Python version × OS × runtime/toolkit build × driver version × GPU compute capability*. Changing any one of the six can turn a working configuration into a broken one.
2. **Vendor support is never uniform within a vendor.** Not every GPU from a manufacturer supports a given backend — support is decided at the *architecture / model* level (NVIDIA `sm_*`, AMD `gfx*`, Intel validated models, Apple Silicon only).
3. **The driver is the most-mistaken layer.** Installing a CUDA-enabled PyTorch wheel does not install or upgrade a driver, and `nvidia-smi` reports *driver capability*, not the installed toolkit. An outdated driver below the CUDA floor prevents runtime initialisation even when hardware is fully capable.
4. **Prebuilt binaries bundle the runtime, not the compiler.** Official PyTorch wheels ship the CUDA runtime libraries; a system-level toolkit (`nvcc`) is only required when building custom C++/CUDA extensions. The same logic applies to Intel, whose runtime libraries arrive through wheel dependencies.
5. **Newer releases actively remove old hardware, and support has two different mechanisms.** CUDA 13.x builds drop legacy architectures (Maxwell `sm_50`, Pascal `sm_6x`, Volta `sm_70`). Within a supported build, some architectures are **compiled in as SASS** while others (Ada `sm_89`) reach the wheel only through **cubin/binary compatibility** — they install the same way but fail differently, so the mechanism belongs in the dataset, not just "supported: yes".
6. **Two failure signatures matter, not one.** Architecture mismatch still surfaces as `no kernel image is available for execution on the device`; but the verified driver-floor failure is `cudaGetDeviceCount returned 3 -> initialization error`, and minor-version compatibility has its own distinct `cudaErrorCallRequiresNewerDriver`. All three are distinct diagnosis paths (§6).
7. **Most conflicts were labelling errors, not factual disputes — and a few are genuinely in the official sources.** After the 2026-12-13 verification pass, ten of the original conflicts resolved into dataset values (§10.1); several were the *same* number answering two different questions (wheel tag vs vendor-validated release; stable vs previous release). What remains is four residual conflicts where the official documentation itself is contradictory or was read from the wrong document class — those are tracked as **RC1–RC6** and must not be settled by choosing the plausible number (§10.2).
8. **Working rule adopted by the team:** *unknown ≠ unsupported.* Missing evidence must be stored as its own state, never silently promoted to "incompatible" — the full reasoning is in §11.

---

## 2. Method and evidence vocabulary

Each finding carries an explicit evidence status. These definitions are used consistently throughout this document.

| Status | Meaning |
|---|---|
| **Verified** | Confirmed against the cited official documentation, with URL and access date recorded. |
| **Partially verified** | Core claim confirmed, but at least one dimension (exact version, OS variant, GPU SKU) is unconfirmed. |
| **Unverified** | Plausible/expected behaviour, not yet checked against an official source. Must not be published as fact. |
| **Unknown** | Cannot be decided from available sources; requires a decision input (project group chat / repository specification). |

Two additional conventions carried over from Batch 1:

- An asterisk (`*`) on a table cell means the value is **hardware- and release-dependent**, not a universal guarantee.
- Values flagged ⚠️ in §10 are **conflicting between the two source documents** and require re-verification before entering the dataset.

---

## 3. Master compatibility matrix (cross-vendor)

Consolidated from the Batch 1 overview table, the per-ecosystem detail tables, and the Batch 1 quick-comparison table.

| Requirement | NVIDIA CUDA | AMD ROCm | Intel XPU / oneAPI | Apple MPS |
|---|---|---|---|---|
| **PyTorch version** | 2.15.0 stable; 2.14.1 is the *previous* release — both Batch 1 numbers were correct answers to different questions | 2.15.0 | Native XPU support in stock wheels from 2.5 | PyTorch 2.15 docs (Apple's own docs not checked) |
| **Python** | 3.11–3.15, **3.15t** experimental; **no `cp310`** wheels for 2.15 (release notes) | 3.11–3.14 (AMD-validated) | Must match the XPU build; Intel-validated 3.11–3.14 | 3.10+ per the PyTorch macOS install page |
| **Operating systems** | Linux (`x86_64`, `aarch64`), Windows (`x86_64`) | Linux; Windows for the exact `gfx` targets in §5.2 | Linux, Windows (release-dependent) | **Version-dependent: macOS 15.0+ (PyTorch 2.15 docs), 12.3+ (2.11 docs)** — "macOS 14.0" dropped; see RC5 |
| **Runtime / toolkit** | `cu132` (default) and `cu134`; `cu126`/`cu130` no longer built for 2.15 — but see RC1 re. 12.8 | Two distinct things: **wheel tag** (`rocm7.14` stable, `rocm10.0` new line) vs **AMD-validated release** (10.2.0). `rocm7.2` belongs to 2.14 and earlier | Intel GPU driver + runtime libraries supplied via wheel dependencies | Metal Performance Shaders (MPS) |
| **Driver** | **≥ 580** for CUDA 13.x minor-version compatibility (NVIDIA table: min `>= 580`, upper range N/A — newer drivers via backward compatibility) | AMD driver stack required alongside the ROCm installation | Intel GPU driver required — **record separately from the runtime** | Apple-managed — no separate driver; compatible macOS + Metal |
| **Hardware support** | Turing, Ampere (`sm_80`/`sm_86`), Hopper, Blackwell compiled **as SASS**; **Ada (`sm_89`) via binary/cubin compatibility, not natively compiled** | Linux: Instinct + validated Radeon. Windows (2.15.0): `gfx1100`, `gfx1101`, `gfx1102`, `gfx1103`, `gfx1150`–`gfx1153`, `gfx1200`, `gfx1201` | Validated Intel client & data-center GPU models, native XPU since 2.5 | Apple Silicon Macs only |
| **Main restriction** | SASS is fixed per build; Ada relies on cubin compatibility; driver floor applies | GPU-specific support + Linux-first configuration | Validated GPU model & exact XPU release | No `float64` / `complex128`; operation-level CPU fallback |
| **Evidence status** | Verified (driver floor, build tags, failure mode); Ada path verified via the NVIDIA compatibility guide | Resolved against AMD + release notes | Resolved (version-specific caveat — see RC6) | Resolved by version, **source caveat** (see RC5) |

> **Resolved 2026-12-13.** The Batch 1 version conflicts that previously made these cells unusable have been settled against official documentation; the residual disagreements that official sources themselves do not settle are tracked as **RC1–RC6 in §10**, not silently resolved.
>
> **Key distinction the original table collapsed:** a *wheel tag* (what you `pip install --index-url .../rocm7.14`) is **not** the same object as a *vendor-validated release* (what AMD certifies, e.g. 10.2.0). Both are legitimate dataset values but must live in different fields, which is exactly how "7.2 vs 10.2" came to look like a contradiction.

---

## 4. The five dimensions that decide compatibility

Batch 1's core teaching, kept as the backbone of the AccelGuard data model. Each dimension is an independent failure source.

| # | Dimension | Rule | Typical failure when ignored |
|---|---|---|---|
| 1 | **PyTorch version** | Different releases support different CUDA / ROCm / XPU builds. | Wheel exists, but not for the backend build you need. |
| 2 | **Python version** | The GPU may be supported while the chosen PyTorch build does not support your interpreter. | No installable wheel; silent fallback to a CPU build. |
| 3 | **Driver** | Installing PyTorch alone does **not** guarantee GPU availability. | CUDA runtime fails to initialise at import/first launch. |
| 4 | **Hardware** | Not every GPU from the same manufacturer supports every backend. | `no kernel image is available for execution on the device`. |
| 5 | **Operating system** | A configuration supported on Linux may be unsupported on Windows. | Feature present upstream but absent for your OS (e.g. NCCL, experimental builds). |

**Consequence for AccelGuard:** a compatibility record is only meaningful as a *complete* six-tuple plus a verification state. A row that states "PyTorch 2.15 works on CUDA" without driver, OS and architecture is not a fact — it is an unrecorded question.

---

## 5. Ecosystem deep dives

### 5.1 NVIDIA — CUDA *(partially verified; deepest evidence in Batch 1)*

#### Configuration requirements

| Research requirement | Finding | Conditions / notes | Evidence |
|---|---|---|---|
| PyTorch build | CUDA-enabled wheels must match the target CUDA build tag. For PyTorch 2.15 the wheels are **`cu132`** (default) and **`cu134`**; `cu126` / `cu130` are reported as no longer built — see **RC1** | CPU-only installs, or mismatched `torch` / `torchvision` / `torchaudio` CUDA builds, prevent GPU execution | Verified for 2.14.1 (`cu126`/`cu130`/`cu132` fetched 2026-12-13); **RC1** open on 2.15 |
| PyTorch version | **2.15.0** stable. The Batch 1 "2.14.1" was the *previous* release, not a competing claim | Which version AccelGuard pins is still a team decision (§11.1) | Verified |
| Python | **3.11–3.15**, with **3.15t experimental**; release notes report **no `cp310` wheels** built for 2.15 | The official install page states 3.10–3.14 in all three OS sections — **RC2**, do not treat either bound as settled | Conflicting — RC2 |
| Runtime / toolkit | CUDA 13.x line; `cu132` is the default wheel, `cu134` also published | Prebuilt binaries bundle CUDA **runtime** libraries; system `nvcc` needed only for custom C++/CUDA extensions | Verified |
| Driver | CUDA 13.x → **minimum driver ≥ 580**, upper range **N/A** (newer drivers work via binary backward compatibility) | `nvidia-smi` reports driver *capability*, not the installed toolkit. Missing the floor gives `cudaGetDeviceCount returned 3 -> initialization error` | **Verified** (NVIDIA compatibility table + worked example: driver 580.65.06 running a CUDA 13.4 runtime on a Tesla T4, `sm_75`, Result = PASS) |
| Hardware architecture | SASS is compiled for Turing, Ampere, Hopper and Blackwell; **Ada runs via cubin/binary compatibility** — a different mechanism with its own conditions | GPU needs matching SASS, PTX, or a documented binary-compatibility path for its compute capability | Verified via the NVIDIA Ada compatibility guide |
| Operating system | Linux `x86_64` / `aarch64`, Windows `x86_64` | Feature availability (NCCL, some experimental builds) varies by OS | Partially verified |

#### Architecture (compute capability) support

Support is **not** a single yes/no per card — there are two distinct mechanisms, and AccelGuard should store which one applies:

| Generation | Compute capability | Mechanism | Status in the 2.15 builds |
|---|---|---|---|
| Maxwell | `sm_50` | — | Dropped in CUDA 13.x builds |
| Pascal | `sm_6x` | — | Dropped in CUDA 13.x builds |
| Volta | `sm_70` | — | Dropped in CUDA 13.x builds |
| Turing | `sm_75` | **SASS** (native) | Compiled into the wheels |
| Ampere | `sm_80`, `sm_86` | **SASS** (native) | Compiled into the wheels |
| Ada Lovelace | `sm_89` | **Cubin / binary compatibility — not natively compiled** | Works through the NVIDIA Ada compatibility path; Batch 1's "no Ada" should be restated as *"not natively compiled"*, not *"unsupported"* |
| Hopper | `sm_90` | **SASS** (native) | Compiled into the wheels |
| Blackwell | `sm_100`, `sm_120` | **SASS** (native) | Compiled into the wheels ("specified Blackwell architectures") |
| Rubin | **`sm_107`** per NVIDIA NVCC documentation | Experimental | **The deep-dive's `sm_130` is rejected — that identifier does not exist.** `sm_107` is recorded on the strength of the NVCC docs; URL still to be pasted into §9.2 |
| Legacy note | `sm_50`–`sm_70` | — | Available only on older / CUDA 12.x builds |

> **Why the mechanism matters for the engine:** native SASS and cubin compatibility fail differently. A cubin-compatibility path can surface as a runtime error rather than an install error, and it is the kind of support that changes between toolkit releases. Recording `sm_89` as simply "supported" would put an RTX 40-series user on a path they cannot diagnose from the dataset alone.

#### Known limitations

- Not every NVIDIA GPU architecture is supported by every PyTorch build; the SASS set is fixed at build time, and Ada reaches the wheels only through cubin compatibility.
- **`sm_130` does not exist.** The deep-dive's "`sm_130` experimental" claim is replaced by **`sm_107`** for Rubin, per NVIDIA's NVCC documentation.
- **CUDA minor-version compatibility — three named conditions, verified** (this replaces the earlier vague "may have limited features"):
  1. **Limited feature set** — features that span both toolkit and driver fail on an older driver with **`cudaErrorCallRequiresNewerDriver`**; the remedy is a newer driver **from the same major family**.
  2. **Applications using PTX do not work on older drivers** — if device code compiles to PTX, the driver must be upgraded. *This weakens the generic "compatible PTX" fallback in the hardware row above: PTX is not a free safety net.*
  3. **Requires an explicit target-architecture argument to `nvcc`** (e.g. `nvcc -arch=sm_xx`).
- Libraries carry interdependencies (NVIDIA's example: each cuDNN version requires a certain cuBLAS) — relevant if AccelGuard reasons about transitive runtime requirements.
- **Driver floor** is a hard gate, not a soft preference: absent the minimum driver, the runtime returns **`cudaGetDeviceCount returned 3 -> initialization error`**.
- **NGC containers must not be merged with pip rows** — see RC4: the 26.10 container ships a **pre-release** PyTorch with CUDA **13.4.3**, while the pip default wheel is CUDA **13.2**.
- **Distribution channel matters:** upstream pip wheels, Conda packages and NVIDIA NGC containers do not necessarily carry identical CUDA/Python/feature combinations for the same release. This difference is still unverified for the chosen release.

#### Distribution channels — an explicit research sub-question

| Channel | What it provides | Open issue |
|---|---|---|
| Upstream pip wheels (`--index-url … /cuXXX`) | Runtime bundled, no toolkit | Exact per-release build tags and Python range per OS |
| Conda packages | Runtime bundled | Whether the Conda matrix matches the pip matrix |
| NVIDIA NGC PyTorch containers | Containerised PyTorch + CUDA + cuDNN, release-pinned Python | Which container release maps to the PyTorch version AccelGuard targets (see Release 26.10 notes) |

---

### 5.2 AMD — ROCm *(verified 2026-12-13)*

| Research requirement | Finding |
|---|---|
| PyTorch version | 2.15.0 ⚠️ (Batch 1 overview also lists 2.14.1) |
| Python | **3.11–3.14** (AMD-validated range) — narrower than the PyTorch-wide 3.11–3.15, so the AMD row must not inherit the NVIDIA range |
| Operating systems | Linux; Windows supported for the specific `gfx` targets listed below |
| ROCm — **wheel tag** | For PyTorch 2.15: **`rocm7.14`** (stable per the release notes) and **`rocm10.0`** (new wheel line). `rocm7.2` belongs to **2.14 and earlier** |
| ROCm — **validated release** | **10.2.0**, per AMD's own validated matrix. *This is a different kind of value from a wheel tag and must not overwrite one* |
| Runtime | ROCm / HIP |
| Driver | Compatible AMD GPU driver plus a ROCm installation |

**Resolved numbering note (this is what made C3 look like a contradiction):** the ROCm line is **7.14 → 10.0 → 10.2.0**, a deliberate renumbering rather than a jump to be reconciled. So Batch 1's "7.2" was a real but older wheel line, and its "10.2" was AMD's validated release — both true, both mislabelled as the same field. Store them as two fields: `wheel_tag` and `validated_release`.

**Limitations**

- **Windows (PyTorch 2.15.0)** is documented for these targets: `gfx1100`, `gfx1101`, `gfx1102`, `gfx1103`, `gfx1150`, `gfx1151`, `gfx1152`, `gfx1153`, `gfx1200`, `gfx1201` — with Python **3.11–3.14**. Record the exact `gfx` target, not the family wildcard.
- Some PyTorch versions are supported **only** on AMD Instinct accelerators.
- End-to-end compatibility depends on the exact GPU model *and* operating system — the same chip can be supported on Linux and unsupported on Windows.
- ROCm remains Linux-first in practice; a Windows row without a specific `gfx` target should stay `Unknown`.

---

### 5.3 Intel — XPU / oneAPI *(resolved, with a version-applicability caveat — RC6)*

- **PyTorch:** XPU support is **native in stock PyTorch wheels from 2.5** for supported Intel client and data-center GPUs — it is not a separate Intel-only fork.
- **Driver vs runtime — keep them separate:** the official wheels require only the **Intel GPU driver**; the runtime libraries arrive through **wheel dependencies**. Batch 1 conflated these into one "runtime + driver" cell; they are now two dataset fields (`minimum_driver`, `runtime_via_wheel`).
- **Runtime naming corrected:** "SYCL" (Batch 1 comparison table) and "oneAPI components" (Batch 1 detail) describe different layers of one stack. For the wheels, the practical statement is *runtime libraries come with the wheel*; the SYCL/oneAPI layering is background, not something the user installs by hand.
- **Operating system:** Linux and Windows support depends on the specific release.
- **Python:** must match the selected XPU build; Intel-validated range is 3.11–3.14.
- **Limitation:** support depends on the Intel GPU architecture and the specific XPU release — only validated GPU models qualify.
- **⚠️ RC6 — do not mix Intel guide versions:** on Linux, Intel's **2.15** guide uses the Intel **OMIX** package set, whereas the **driver versions found were from Intel's 2.16 validated set**. A 2.15 pin must be populated from the **2.15** page; using the 2.16 driver values alongside a 2.15 wheel would be an unverified pairing.
- **Source:** Intel Developer documentation (URL to be pasted into §9.2 — Batch 1 named the source but recorded no link).

---

### 5.4 Apple — MPS *(resolved by version, with a source-attribution caveat — RC5)*

| Research requirement | Finding |
|---|---|
| PyTorch version | MPS support documented per release; Batch 1's "2.11.0" was one guide's pin, not an Apple ceiling |
| Python | 3.10+ per the PyTorch macOS install page (that page's own recommendation is 3.10–3.14) |
| Operating system | **macOS floor is version-dependent:** PyTorch **2.15** docs indicate **macOS 15.0+**; PyTorch **2.11** docs indicate **12.3+**. **Batch 1's "macOS 14.0" is dropped** — no source supports it |
| Hardware | Apple Silicon Mac |
| Runtime | Metal Performance Shaders (MPS) |
| Driver | No NVIDIA-style driver; requires compatible macOS and Metal support |

**Limitations**

- MPS does **not** support `float64` or `complex128`; double-precision work must run on CPU. (Now documented in the PyTorch 2.15 MPS docs, not merely observed.)
- Some operations fall back to CPU; a backend being "available" does not mean every op executes on GPU.
- MPS availability depends jointly on Mac hardware, macOS version and the PyTorch build — which is why the macOS floor is recorded **per PyTorch version**, never as one global number.
- **⚠️ RC5 — source attribution:** the 15.0+ / 12.3+ figures come from **PyTorch's own** docs, and they appear in each version's *availability-check messages*, not in a formal requirements table. **Apple's documentation has not been consulted.** Note also that PyTorch's general macOS install page states **macOS 10.15 (Catalina) or above** — that is the general/CPU baseline, a different scope from MPS GPU acceleration. Tag each Apple cell with *which document* it came from; mixing a general install page with an MPS-specific guide is precisely what produced the earlier 10.15-vs-14.0 confusion.

---

## 6. Failure modes and diagnostics

| Failure mode | Symptom | Root cause | First check |
|---|---|---|---|
| Architecture not in build | `no kernel image is available for execution on the device` | Build contains no SASS for this compute capability and no applicable binary-compatibility path | Compare GPU compute capability against the build's compiled-SASS set **and** the compatibility paths in §5.1 |
| Driver below floor | `cudaGetDeviceCount returned 3 -> initialization error`, then `Result = FAIL` from deviceQuery | Driver older than the CUDA 13.x floor (`>= 580`) | `nvidia-smi` driver line vs. the required minimum |
| Feature needs newer driver | `cudaErrorCallRequiresNewerDriver` | Feature spans toolkit *and* driver; minor-version compatibility does not supply it | Upgrade the driver within the same major family |
| PTX on an old driver | Works on one machine, fails on another with an older driver | Applications using PTX do **not** work on older drivers under minor-version compatibility | Driver version, not toolkit version |
| Missing `-arch` at build time | Extension builds but fails on the target GPU | Minor compatibility requires an explicit `-arch=sm_xx` for `nvcc` | Rebuild with the target architecture argument |
| Wrong wheel flavour | Backend unavailable, no error | CPU-only wheel, or a different `cuXXX` tag than intended | Print `torch.__version__` and `torch.version.cuda` |
| Mixed library builds | Import/runtime errors, partial GPU use | `torch` / `torchvision` / `torchaudio` from different CUDA builds | Verify all three come from the same index/tag |
| Container ≠ pip | Works in the container, different result from a wheel install | NGC 26.10 ships a **pre-release** PyTorch (`2.15.0a0+…`) with CUDA **13.4.3**, while the pip default is CUDA **13.2** | Check which channel produced the result before recording it |
| Feature-level gap | Backend works, specific op fails or is slow | Op unsupported on backend (e.g. `float64` on MPS); OS-specific feature (NCCL) | Test the specific op; check OS-specific notes |
| Toolkit assumption | Custom extension build fails | System `nvcc` / toolkit absent, though the runtime is bundled | Install toolkit only if compiling extensions |

**Standard PyTorch diagnostics** *(generic commands, not taken from the source documents — use them to convert a claim into an observation)*

```bash
# NVIDIA
nvidia-smi                       # driver + reported CUDA capability (not the toolkit)
python -c "import torch; print(torch.__version__, torch.version.cuda)"
python -c "import torch; print(torch.cuda.is_available(), torch.cuda.device_count())"
python -c "import torch; print(torch.cuda.get_device_capability(), torch.cuda.get_device_name())"

# AMD / Intel / Apple backends
python -c "import torch; print(torch.version.hip)"
python -c "import torch; print(torch.xpu.is_available())"
python -c "import torch; print(torch.backends.mps.is_available(), torch.backends.mps.is_built())"
rocm-smi                         # AMD side, where available
```

---

## 7. Test scenario templates

Record every evaluation as one of four states — this is the state machine AccelGuard should persist.

| State | Definition | Example from Batch 1 |
|---|---|---|
| **Compatible** | Supported compute capability + driver at or above the floor + matching CUDA-enabled PyTorch build | Turing / Ampere / Hopper / Blackwell `sm_*` target compiled in the wheel, driver ≥ 580, `cu132` wheel, Python 3.11–3.15 |
| **Compatible via binary compatibility** | Runs, but the architecture is *not* compiled into the wheel — reached through SASS/cubin compatibility | Ada `sm_89` on a `cu132`/`cu134` wheel (§5.1) — same install steps, different failure mode |
| **Incompatible** | Positive evidence that the combination fails | Driver below the CUDA floor (`cudaGetDeviceCount returned 3 -> initialization error`); or GPU architecture with no kernels in the selected build (Maxwell `sm_50` on CUDA 13.x) |
| **Needs validation** | Plausible but untested tuple | The specific PyTorch + CUDA + driver + Python + OS + GPU tuple from the research & data group chat (C10, still open) |
| **Unknown** | No evidence in either direction | Apple's own macOS requirement (RC5); the Intel driver pin for a 2.15 target (RC6) |

**Scenario set to run per backend**

1. **Happy path** — documented combination, minimal script, GPU tensor + one matmul + one train step.
2. **Driver-floor boundary** — driver just below the documented minimum; capture the exact error text.
3. **Architecture boundary** — GPU dropped by the backend generation (e.g. Volta on a CUDA 13.x build).
4. **Python boundary** — unsupported interpreter against a supported GPU/driver pair.
5. **OS boundary** — same hardware/driver on Linux vs. Windows.
6. **Feature boundary** — a known unsupported op (e.g. `float64` on MPS) to test operation-level fallback reporting.

---

## 8. Recommended data model for the AccelGuard dataset

Batch 1's initial fields, kept verbatim and then extended with the fields required to make the schema store *uncertainty* rather than lose it.

| Field | Example | Notes |
|---|---|---|
| `vendor` | NVIDIA | |
| `backend` | CUDA | |
| `pytorch_version` | 2.15.0 | |
| `python_versions` | 3.11–3.15 | Store an explicit **list**, not a range — ranges hid the 3.10/3.15 problem. Add `python_experimental` (`3.15t`) |
| `operating_system` | Linux / Windows | One row per OS is safer than a combined string |
| `runtime_version` | CUDA 13.2 | Store the build tag too (`cu132`) |
| `wheel_tag` | `rocm7.14`, `rocm10.0`, `cu132` | **Extension** — what you actually `pip install`. Do not merge with `validated_release` |
| `validated_release` | ROCm 10.2.0 | **Extension** — what the vendor certifies. A *different kind of value* from `wheel_tag`; conflating them created the "7.2 vs 10.2" false conflict |
| `kernel_mechanism` | sass_native / binary_compatibility / ptx | **Extension** — `sm_89` is `binary_compatibility`, the rest are `sass_native`; these fail differently (§5.1) |
| `minimum_driver` | 580 | Add `driver_condition` (e.g. "CUDA 13.x minor-version compatibility; upper range N/A") |
| `hardware_architecture` | Blackwell | Store machine identifiers as well (`sm_100`, `gfx1103`) — use the **exact** target, not a family wildcard |
| `limitations` | Architecture-dependent | Free text |
| `source_url` | Official documentation | **Mandatory**; a row without a URL is `Unknown` by definition |
| `source_scope` | general-macos-page / mps-docs / release-notes | **Extension** — which document within a vendor; needed after the Apple 10.15-vs-15.0 confusion |
| `compatibility_state` | compatible / incompatible / needs_validation / unknown | **Extension** — the state machine from §7 |
| `evidence_status` | verified / partially_verified / unverified / unknown | **Extension** — see §2 |
| `verified_by` | Initials or name | **Extension** — Batch 1 has one named researcher; keep it per row |
| `access_date` | 2026-12-13 | **Extension** — vendor matrices change; dated evidence ages visibly |
| `distribution_channel` | pip wheel / NGC container | **Extension** — **Conda is not an official channel after 2.5**, so `conda` is not a legal value for 2.15 rows (Anaconda `main` / conda-forge are third-party) |
| `feature_gaps` | `float64` unsupported on MPS | **Extension** — separates "backend unavailable" from "op-level fallback" |
| `notes` | RC1 open on cu126/cu130 for 2.15 | **Extension** — where RC items from §10 live |

**Seed rows (one per backend — the values below are the verified dataset values; validate against your own hardware before promoting `compatibility_state`)**

| vendor | backend | pytorch_version | python_versions | operating_system | wheel_tag | validated_release | minimum_driver | hardware_architecture | kernel_mechanism | distribution_channel | evidence_status | compatibility_state |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| NVIDIA | CUDA | 2.15.0 | 3.11, 3.12, 3.13, 3.14, 3.15 (3.15t exp.) | Linux / Windows | `cu132`, `cu134` | — | 580 | Turing `sm_75`, Ampere `sm_80`/`sm_86`, Hopper `sm_90`, Blackwell `sm_100`/`sm_120` | sass_native | pip wheel | verified (driver floor, build tags) | needs_validation |
| NVIDIA | CUDA | 2.15.0 | as above | Linux / Windows | `cu132` | — | 580 | Ada `sm_89` | **binary_compatibility** | pip wheel | verified via NVIDIA Ada guide | needs_validation |
| AMD | ROCm | 2.15.0 | 3.11, 3.12, 3.13, 3.14 | Linux | `rocm7.14` (stable), `rocm10.0` (new line) | 10.2.0 | AMD driver stack | Instinct + validated Radeon | — | pip wheel | resolved vs AMD docs | needs_validation |
| AMD | ROCm | 2.15.0 | 3.11, 3.12, 3.13, 3.14 | **Windows** | `rocm7.14` / `rocm10.0` | 10.2.0 | AMD driver stack | `gfx1100`, `gfx1101`, `gfx1102`, `gfx1103`, `gfx1150`–`gfx1153`, `gfx1200`, `gfx1201` | — | pip wheel | resolved vs AMD docs | needs_validation |
| Intel | XPU | 2.5+ (native in stock wheels) | 3.11–3.14 (Intel-validated) | Linux / Windows (release-dependent) | stock PyTorch wheel | — | Intel GPU driver (version per the matching guide — RC6) | Validated Intel client & data-center models | — | pip wheel (runtime via wheel deps) | resolved (RC6 caveat) | needs_validation |
| Apple | MPS | per PyTorch version | 3.10+ | macOS **15.0+** for 2.15; **12.3+** for 2.11 (RC5) | stock PyTorch wheel | — | Apple-managed | Apple Silicon | — | pip wheel | resolved by version, source caveat | needs_validation |

---

## 9. Evidence and sources

### 9.1 Claims with verified official sources

| Claim | Official source | Section | Status |
|---|---|---|---|
| PyTorch installation builds and previous-versions matrix | PyTorch — Get Started / Previous Versions · https://pytorch.org/get-started/previous-versions/ | Previous PyTorch Versions | Verified |
| CUDA minor-version compatibility, driver floors, architecture support | NVIDIA CUDA Compatibility Docs · https://docs.nvidia.com/deploy/cuda-compatibility/latest/minor-version-compatibility.html | Minor Version Compatibility | Verified |
| Data-center driver branches vs. CUDA toolkit support | NVIDIA Data Center Driver Docs · https://docs.nvidia.com/datacenter/tesla/drivers/latest/supported-drivers-and-cuda-toolkit-versions.html | Supported Drivers and CUDA Toolkit Versions | Verified |
| PyTorch container CUDA & Python environment details | NVIDIA PyTorch Release Notes, Release 26.10 · https://docs.nvidia.com/deeplearning/frameworks/pytorch-release-notes/rel-26-10.html | Contents of the PyTorch container | Verified |
| Target PyTorch / CUDA / Python / OS / GPU for this task | AccelGuard group chat / repo · https://github.com/pizzafeastbuddies/AccelGuard-AI_Hardware_Compatibility_Engine-.git | Research scope | Unknown |

All verified URLs accessed 2026-12-12. *(Access dates in the deep-dive source.)*

### 9.2 Sources used in the 2026-12-13 verification pass

URLs below are only those actually supplied during verification. Where a link was not supplied, the row says so rather than guessing one — a row with no URL stays `Unknown` by our own rule.

| Ecosystem | Claim it supports | URL | Access date | Status |
|---|---|---|---|---|
| PyTorch | Which builds/wheel tags exist per release; previous-versions list | https://pytorch.org/get-started/previous-versions/ | 2026-12-13 | Fetched by me |
| PyTorch | Stable = 2.15.0; selector build list; Python recommendation | https://pytorch.org/get-started/locally/ | 2026-12-13 | Fetched by me |
| NVIDIA | CUDA 13.x driver floor `>= 580`; the three minor-version-compatibility conditions; the `initialization error` string | https://docs.nvidia.com/deploy/cuda-compatibility/latest/minor-version-compatibility.html | 2026-12-13 | Fetched by me |
| NVIDIA | Ada (`sm_89`) runs through cubin/binary compatibility, not native compilation | https://docs.nvidia.com/cuda/ada-compatibility-guide/ | 2026-12-13 | Supplied in the verification pass |
| AMD | ROCm line 7.14 → 10.0 → 10.2.0 is a deliberate renumbering, not a version jump to reconcile | https://rocm.docs.amd.com/en/docs-10.0.0/about/transition-guide-TheRock.html | 2026-12-13 | Supplied in the verification pass |
| PyTorch | 2.15 release notes — Python 3.11–3.15, 3.15t experimental, no `cp310`; `cu132`/`cu134` wheels; `rocm7.14` and `rocm10.0` wheels; driver ≥ 580 and Turing-or-newer floor for CUDA 13 | https://github.com/pytorch/pytorch/releases/tag/v2.15.0 | 2026-12-13 | Captured |
| PyTorch | Release matrix (RELEASE.md) — Python `>=3.11, <=3.15` (3.15t experimental) for 2.15; CUDA 13.2.2 / 13.4.3 SASS-only architecture list; stable ROCm 7.14 | https://github.com/pytorch/pytorch/blob/main/RELEASE.md | 2026-12-13 | Captured |
| NVIDIA | NVCC docs listing Rubin as `sm_107` (basis for rejecting `sm_130`) | https://docs.nvidia.com/cuda/pdf/CUDA_Compiler_Driver_NVCC.pdf | 2026-12-13 | Captured |
| AMD | Windows `gfx` target list and Python 3.11–3.14 for PyTorch 2.15.0 (ROCm Core SDK 10.2.0 release notes) | https://rocm.docs.amd.com/en/latest/about/release-notes.html | 2026-12-13 | Captured |
| AMD | ROCm 10.2.0 validated matrix (PyTorch 2.15.0 / 2.14.0 / 2.13.0, Python 3.11–3.14) | https://rocm.docs.amd.com/en/latest/compatibility/compatibility-matrix.html | 2026-12-13 | Captured |
| AMD | 7.14 → 10.0 renumbering announcement | https://rocm.blogs.amd.com/ecosystems-and-partners/rocm-x-blog/README.html | 2026-12-13 | Captured (vendor blog) |
| Intel | Driver-only requirement; runtime via wheel deps (generic page, currently tracks 2.16) | https://www.intel.com/content/www/us/en/developer/articles/tool/pytorch-prerequisites-for-intel-gpu.html | 2026-12-13 | Captured |
| Intel | **2.15-specific** prerequisites (OMIX package set) — use for a 2.15 pin | https://www.intel.com/content/www/us/en/developer/articles/tool/pytorch-prerequisites-for-intel-gpu/2-15.html | 2026-12-13 | URL captured; driver values on it **not yet read** (RC6) |
| Intel | Native XPU in stock PyTorch since 2.5 | https://www.intel.com/content/www/us/en/developer/tools/oneapi/optimization-for-pytorch.html | 2026-12-13 | Captured |
| PyTorch / Apple | MPS `float64` / `complex128` limits; macOS 15.0+ (2.15) | https://docs.pytorch.org/docs/2.15/notes/mps.html | 2026-12-13 | Captured (PyTorch docs, not Apple) |
| PyTorch / Apple | macOS 12.3+ (2.11 docs) | https://docs.pytorch.org/docs/2.11/notes/mps.html | 2026-12-13 | Captured (PyTorch docs, not Apple) |
| PyTorch | Conda: official `pytorch` channel deprecated after 2.5 | https://github.com/pytorch/pytorch/issues/138506 | 2026-12-13 | Captured |
| NVIDIA | NGC PyTorch 26.10 contents (Ubuntu 24.04, Python 3.12, CUDA 13.4.3, PyTorch 2.15.0a0+875d815502, cuDNN 9.27.0.42, TensorRT 11.4.0.106) | https://docs.nvidia.com/deeplearning/frameworks/pytorch-release-notes/rel-26-10.html | 2026-12-12 (Batch 1) | Link from Batch 1; values now extracted |
| General | AccelGuard scope / target configuration | https://github.com/pizzafeastbuddies/AccelGuard-AI_Hardware_Compatibility_Engine-.git | — | Team decision, not a doc source |

### 9.3 Secondary / academic literature cited in Batch 1

- Dymora, P., Mazurek, M., & Elgass, P. (2025, May). *Comparison of neural network training time using CPU and GPU with NVIDIA CUDA technology.* In Conference on Automation (pp. 296–306). Cham: Springer Nature Switzerland.
- Ghosh, A., Nayak, A., Panwar, A., & Basu, A. (2025). *PyGraph: Robust compiler support for CUDA graphs in PyTorch.* arXiv preprint arXiv:2503.19779.
- Vasudevan, S. K., Dantu, N. V., Pulari, S. R., & Murugesh, T. S. (2023). *Machine Learning with OneAPI.* CRC Press.

> These support the *why it matters* narrative (measurable CPU→GPU gains, CUDA-graph compiler behaviour, oneAPI tooling) but are **not** compatibility authority. Version/driver claims must come from vendor matrices.

---

## 10. Resolution register

### 10.1 Resolved 2026-12-13 (originally the C-items; the dataset values are now in §3, §5, §8)

| # | Was | Now recorded as |
|---|---|---|
| C1/C2 | PyTorch "2.14.1" vs "2.15" | **Not a conflict** — 2.15.0 is current stable, 2.14.1 is the previous release. Label the field, don't reconcile it |
| C3 | ROCm "7.2" vs "10.2.0" | The line is **7.14 → 10.0 → 10.2.0**, a deliberate renumbering. Store `wheel_tag` (`rocm7.14`, `rocm10.0`) and `validated_release` (10.2.0) as **separate fields**; `rocm7.2` belongs to 2.14 and earlier |
| C5 | "Ada not supported" | Ada `sm_89` works via **cubin/binary compatibility**, not native compilation. Restate, don't delete |
| C6 | "`sm_130` / Rubin" | **`sm_130` does not exist — claim rejected.** NVIDIA's NVCC documentation places Rubin at **`sm_107`** |
| C7 | Intel "SYCL vs oneAPI" | Runtime libraries come **with the wheel dependencies**; only the Intel GPU **driver** is a separate install. Split into two fields |
| C8 | Missing source URLs | Partially closed — §9.2 now carries the URLs actually used; five rows still need their link pasted |
| C11 | Conda parity | **No official Conda channel after 2.5.** Anaconda `main` and conda-forge builds are third-party, so `conda` is not a legal `distribution_channel` value for 2.15 |
| C14 | AMD Windows scope | Exact targets: `gfx1100`, `gfx1101`, `gfx1102`, `gfx1103`, `gfx1150`–`gfx1153`, `gfx1200`, `gfx1201`, Python 3.11–3.14 |
| C16 | Apple "macOS 14.0" | **Dropped.** macOS floor is **version-dependent**: 15.0+ for PyTorch 2.15, 12.3+ for 2.11 (see RC5) |
| C17 | NGC 26.10 contents | Ubuntu 24.04, Python 3.12, CUDA 13.4.3, PyTorch **2.15.0a0+875d815502** (pre-release), cuDNN 9.27.0.42, TensorRT 11.4.0.106 — **keep NGC rows separate from pip** |

### 10.2 Residual conflicts — official sources do not settle these

These are **not** waiting on more reading; they are genuine disagreements in the sources themselves. Do not pick the plausible one — the recommended action is the hard evidence in each case.

| # | Residual conflict | Side A | Side B | Recommended way to settle it | Status |
|---|---|---|---|---|---|
| **RC1** | **CUDA build tags for PyTorch 2.15** | Two official PyTorch repo documents agree: the 2.15.0 release notes say wheels are `cu132` + `cu134` (`cu126`/`cu130` dropped), and the RELEASE.md CUDA matrix lists only CUDA 13.2.2 and 13.4.3 | The install selector, as recorded in an earlier pass, also rendered CUDA 12.8 for Stable 2.15.0. **Not reproduced** in the final pass: the cached copy of the page served at that time showed stable 2.7.0 | Still settle with hard evidence: list the wheel index for 2.15.0 and see which `cuXXX` directories contain files. Until then store `cu132`/`cu134` as `verified (release notes + RELEASE.md)` and `cu128` as `unknown`, not as unsupported | **OPEN — narrowed; leaning cu132/cu134** |
| **RC2** | **Python bounds for PyTorch 2.15** | Three official repo-level sources agree: release notes (no `cp310` wheels), RELEASE.md (`>=3.11, <=3.15`, 3.15t experimental) and AMD (3.11–3.14 validated) | The install page prose (3.10–3.14 plus a "3.11 or later" banner) was self-inconsistent when recorded; not re-readable in the final pass (stale cache) | Confirm with `cpXXX` tags in the wheel filenames. Store 3.11–3.15 for NVIDIA/pip, 3.11–3.14 for AMD, and treat the install-page prose as the outlier | **MOSTLY SETTLED — wheel-filename check pending** |
| **RC3** | NVIDIA Python range vs AMD's | PyTorch-wide 3.11–3.15 | AMD validates only 3.11–3.14 | Not a conflict once separated: the *wheel exists*, the *vendor validates a narrower set*. Store per-vendor, never inherit a range across rows | Resolved as a scoping rule |
| **RC4** | pip vs NGC | pip default wheel: CUDA **13.2**, released 2.15.0 | NGC 26.10: CUDA **13.4.3**, **pre-release** `2.15.0a0+875d815502` | Keep as two rows. A result from one channel is not evidence about the other | Resolved as a schema rule |
| **RC5** | **Apple macOS floor — source attribution** | Values come from **PyTorch's** docs, and they are **availability-check messages**, not requirement tables. Apple's own docs **not consulted** | PyTorch's general macOS page says **macOS 10.15+** (general/CPU baseline, different scope) | Before publishing, either (a) find Apple's own statement, or (b) label the cell "per PyTorch 2.15 MPS docs, availability-check wording" — never present 15.0+ as an Apple requirement | **OPEN — wrong document class** |
| **RC6** | **Intel driver versions for a 2.15 pin** | Intel publishes a per-release page for 2.15 (OMIX package set) | The generic page and the driver values captured track the 2.16 validated set (Windows driver 32.0.101.9175; Linux Level Zero 1.32.0, `libigc2` 2.41.16, `intel-ocloc` 26.35.39758.21) | Open the **2.15** page (URL in §9.2) and copy its driver row; store the 2.16 values only on 2.16 rows | **OPEN — URL found, values not yet read** |
| C9 | Batch 1 truncation | Word file ends mid-sentence at "…starting with these fields:" | — | Still needs the missing tail from the document owner; §8 remains our reconstruction | OPEN — not answerable from docs |
| C10 | Target configuration | — | — | Group-chat decision (§11.1) | OPEN — not answerable from docs |

---

## 11. Research guardrails and open decisions

### 11.1 Questions that cannot be answered from documentation

These block finalising the dataset and require input from the AccelGuard group chat / repository:

1. Which **exact** PyTorch version, CUDA version, Python version, OS and GPU architecture are targeted?
2. Are upstream PyTorch wheels, NVIDIA NGC containers, or **both** in scope for this batch?
3. What is the actual target GPU SKU inventory, multi-GPU topology and workload-specific kernel requirement? (Listed as unknown in the deep-dive.)

### 11.2 Guardrails adopted from Batch 1

Five "matters" rules — each maps to a mandatory dataset field:

- **PyTorch version matters** → different releases support different CUDA/ROCm/XPU builds.
- **Python version matters** → a supported GPU can still be blocked by an unsupported interpreter.
- **Drivers matter** → installing PyTorch alone does not guarantee GPU availability.
- **Hardware matters** → not every GPU from the same manufacturer supports every backend.
- **Operating system matters** → a Linux-supported configuration may be unsupported on Windows.

Three decision rules for the engine's logic:

1. **Do not assume all GPUs from one manufacturer are supported** — check architecture and model, not just vendor.
2. **Do not assume the newest driver is always sufficient** — verify the official minimum driver and runtime requirements; a new driver on an unsupported toolkit path is not a fix.
3. **Keep unknown compatibility separate from unsupported compatibility** — missing evidence does not mean incompatibility. This is why `compatibility_state` and `evidence_status` are distinct columns in §8, and why the engine must render "no data" differently from "not supported".

---

## 12. Next actions

| Priority | Action | Owner / input |
|---|---|---|
| P0 | **RC1** — list the actual 2.15.0 wheel index directories; release notes and RELEASE.md say `cu132`+`cu134`, the earlier selector observation (12.8) is unreproduced | Research & Data |
| P0 | **RC2** — read `cpXXX` in the 2.15.0 wheel filenames to close the Python bound (three repo-level sources already say 3.11–3.15) | Research & Data |
| P0 | Get the target six-tuple (PyTorch / CUDA / Python / OS / driver / GPU) from the group chat — C10 | Group chat |
| P1 | **RC5** — decide whether an Apple-published requirement page exists for the MPS macOS floor; otherwise every macOS row must carry the *document class* ("PyTorch availability-check text", not "Apple requirement"), since PyTorch's general macOS page still says 10.15+ | Research & Data |
| P1 | **RC6** — re-read Intel's **2.15** Linux guide for the 2.15 pin; the driver versions currently on file belong to the 2.16 validated set, so they must not be used for a 2.15 row | Research & Data |
| P1 | ~~Paste the five remaining source URLs~~ **Done 2026-12-13** (§9.2). Remaining: read the driver row on the Intel 2.15 page | Research & Data |
| P1 | Recover the truncated tail of the Batch 1 document — C9 | Document owner |
| P1 | Decide distribution-channel scope (pip / conda / NGC) and confirm the schema split it implies — C11, RC4 | Group chat |
| P2 | Instantiate the §8 schema and seed it with the seven rows, using the correct starting state per row rather than a blanket `needs_validation` | Engineering |
| P2 | Run the §7 scenario set per backend and log exact error strings for the failure library | Engineering |

---

## Appendix A — Batch 1 quick comparison (as recorded, with flags)

| Requirement | NVIDIA | AMD | Intel | Apple |
|---|---|---|---|---|
| Backend | CUDA | ROCm | XPU | MPS |
| PyTorch | 2.15 ⚠️ | 2.15 ⚠️ | 2.5+ | 2.11 documented by Apple |
| Python | 3.11–3.15* | 3.11–3.14 | 3.11–3.15* | 3.10+ |
| OS | Linux, Windows | Linux, Windows* | Linux, Windows 11* | macOS |
| Runtime | CUDA 13.2 | ROCm 10.2 ⚠️ | SYCL | Metal |
| Driver | NVIDIA driver | AMD driver | Intel GPU driver | macOS / Metal |
| Main restriction | GPU architecture | GPU-specific support | Validated GPU models | No `float64` |

`*` Windows, Linux and Python support depend on the particular hardware and release. Python 3.15 is experimental in the PyTorch 2.15 release matrix. Apple version information comes from its separately maintained installation guide.

**How each flagged cell resolved after verification (see §10.1):**

| Cell | Batch 1 recorded | Resolved value |
|---|---|---|
| NVIDIA PyTorch `2.15` ⚠️ | Contradicted the deep-dive's 2.14.1 | Both correct — **2.15.0** is current stable, **2.14.1** is the previous release. Different questions, same answer field |
| AMD PyTorch `2.15` ⚠️ | Same disagreement | **2.15.0** |
| AMD Runtime `ROCm 10.2` ⚠️ | Looked like a wrong version | Not wrong, mislabelled: 10.2.0 is AMD's **validated release**, the 2.15 **wheel tags** are `rocm7.14` / `rocm10.0` |
| Apple PyTorch `2.11` | Implied a frozen Apple requirement | Version-dependent — 2.15 docs say macOS 15.0+, 2.11 docs say 12.3+ (RC5) |
| Apple Python `3.10+` | Internally consistent across all three Batch 1 tables | Consistency ≠ verification. PyTorch-wide 2.15 range is 3.11–3.15 and the release notes say no `cp310` wheels — see RC2 before using 3.10 |
| NVIDIA Runtime `CUDA 13.2` | No flag | Still the pip default, but it must not be merged with the NGC container's 13.4.3 (RC4) |

*(Appendix A reproduces the Batch 1 quick-comparison table exactly as recorded, so the ⚠️ flags still line up with the resolution register in §10.1; the table above it is therefore a historical record, not current guidance.)*

## Appendix B — Consolidation note

This document merges two Batch 1 artefacts and adds structure, not new facts. It was then **revised against the verification pass completed on 2026-12-13**, which turned most cross-document disagreements into dataset values (§10.1) and left four genuine ones open (§10.2).

- **From the Batch 1 overview (docx):** the four-ecosystem scope, the per-ecosystem detail tables, the "five dimensions" rules, the three decision rules, the source shortlist, the quick-comparison table, and the initial database field list.
- **From the NVIDIA deep-dive (md):** the CUDA build-tag list, compute-capability support and dropped legacy architectures, the driver floor with its `nvidia-smi` caveat, minor-version / forward-compatibility conditions, the `no kernel image` failure mode, the channel-difference open question, the four verified official sources with URLs and access dates, and the unknown-vs-unsupported discipline.
- **Added during consolidation:** the evidence vocabulary (§2), the failure-mode/diagnostic table (§6), the validation-state model (§7), the extended schema fields (§8), and the resolution register (§10).
- **Changed by the verification pass:** the ROCm wheel-tag vs validated-release split (§5.2), the `sm_130` → `sm_107` correction and the Ada binary-compatibility mechanism (§5.1), the version-dependent macOS floor (§5.4), the Intel driver/runtime split and OMIX caveat (§5.3), the NGC 26.10 component set, the conda deprecation, and the three NVIDIA failure strings (§6). The Batch 1 claims that were superseded are recorded in §10.1 rather than quietly deleted, so the trail from "what we first wrote" to "what we now store" stays auditable.

No version number, driver floor, architecture identifier or URL in this document was invented. Every such value is traceable either to one of the two source documents or to a verified official page, and where the official sources themselves disagree the disagreement is kept in §10.2 with a harder way to decide it — typically *the wheel index directory and wheel filenames outrank prose on an install page*. §6 commands and §8 extension fields are explicitly marked as additions.


---

## Appendix C — How the verification was done (method and logic)

This is a record of the procedure used in the 2026-12-13 pass, so it can be reused.

1. **Triage by blast radius.** Items were ordered by how many dataset rows a wrong answer would invalidate (ROCm version and Python bound first, single-cell facts last).
2. **Primary sources only.** A claim closed only on a vendor or upstream-project page: PyTorch release notes and RELEASE.md, AMD ROCm docs and release notes, NVIDIA CUDA/NGC docs, Intel developer pages. Forum posts, blogs and aggregators gave context or leads, never closure.
3. **Same-day, dated evidence.** Every captured source carries an access date (2026-12-13). Versioned pages (Intel 2.15 vs 2.16, PyTorch MPS 2.11 vs 2.15) were matched to the PyTorch version being pinned.
4. **Stale-source detection.** When a fetched page contradicted the release it should describe (the install selector showed stable 2.7.0), it was discarded and the claim re-sourced from release notes and RELEASE.md. This is why RC1 and RC2 are narrowed, not closed.
5. **Dissolve false conflicts before resolving real ones.** Most conflicts were one number answering two questions (wheel tag vs validated release; previous vs current release). Splitting fields (`wheel_tag` / `validated_release`) removed them without choosing a side.
6. **Keep what cannot be settled.** Where official sources disagree or the document class is wrong (Apple floor from PyTorch docs), the item stays open with the harder test that would settle it (wheel index, wheel filenames, `torch.cuda.get_arch_list()`).
7. **Cross-source comparison.** Overlapping sources were compared cell by cell (PyTorch release notes vs RELEASE.md vs AMD matrix on Python and ROCm). Agreement across independent official documents counts as stronger evidence than any single page.

## Appendix D — Change log vs the previous version

| Area | Change |
|---|---|
| Header | Added revision row (v2) |
| §9.2 | All "link not yet pasted" rows replaced with captured URLs; added RELEASE.md, AMD matrix, ROCm 10 announcement, Intel 2.15 page, MPS 2.15 and 2.11 pages, conda deprecation issue |
| RC1 | Release notes and RELEASE.md agree on `cu132`/`cu134`; the selector's `cu128` observation is unreproduced (stale cache). Narrowed, still open |
| RC2 | Three repo-level sources agree on 3.11–3.15; moved to "mostly settled" pending wheel filenames |
| RC6 | Found the Intel 2.15 page URL; its driver values remain unread; the 2.16 values are labelled so they cannot be mistaken for 2.15 |
| §12 | URL task marked done; RC1/RC2 actions reworded |
| Items 3 and 7 | Ada support rests on the RELEASE.md SASS-only list plus NVIDIA's cubin rule. MPS floors are sourced per version from the 2.15 and 2.11 PyTorch docs. The Apple-document caveat (RC5) stays open |

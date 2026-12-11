import { localBuildTag, normalizeKey } from './catalog';
import { missingEnvFields } from './environment';
import { parseVersion, cudaTagVersion, rocmTagVersion, cudaVersionsCompatible, rocmVersionsCompatible, pythonCompatibility, shortVersion } from './versions';
import {
  ENGINE_VERSION,
  RULE_ENGINE_VERSION,
  type Analysis,
  type Confidence,
  type Dependency,
  type Finding,
  type FindingCategory,
  type FindingStats,
  type FindingStatus,
  type Mitigation,
  type ProjectProfile,
  type RiskScores,
  type Severity,
  type TargetEnvironment,
  type Vendor,
  type Verdict,
} from './types';

const VENDOR_NAME: Record<Vendor, string> = {
  nvidia: 'NVIDIA CUDA',
  amd: 'AMD ROCm',
  intel: 'Intel XPU',
  cpu: 'CPU-only',
};

const WEIGHTS: Record<Severity, number> = {
  critical: 48,
  high: 30,
  medium: 14,
  low: 5,
  info: 0,
};

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

const hasDep = (deps: Dependency[], names: string[]) => {
  const set = new Set(names.map(normalizeKey));
  return deps.find((dep) => set.has(normalizeKey(dep.name)));
};

const torchDep = (profile: ProjectProfile) => hasDep(profile.dependencies, ['torch', 'pytorch']);
const itemEvidence = (profile: ProjectProfile, keys: string[]): string[] =>
  profile.signals.items.filter((item) => keys.includes(item.key)).map((item) => item.evidence);
const unique = <T,>(values: T[]): T[] => [...new Set(values)];

type NewFinding = Omit<Finding, 'id'>;

function mitigation(input: Omit<Mitigation, 'applied'>): Mitigation {
  return { ...input, applied: false };
}

export function analyzeProject(profile: ProjectProfile, target: TargetEnvironment): Analysis {
  const findings: NewFinding[] = [];
  const deps = profile.dependencies;
  const signals = profile.signals;
  const vendor = target.vendor;
  const vName = VENDOR_NAME[vendor];
  const isNvidia = vendor === 'nvidia';
  const isAmd = vendor === 'amd';
  const isIntel = vendor === 'intel';
  const isCpu = vendor === 'cpu';

  const add = (finding: NewFinding) => {
    findings.push(finding);
  };

  const depList = (list: Dependency[]) => list.map((dep) => `${dep.name}${dep.spec ? dep.spec : ''}`).join(', ');

  // ---------------------------------------------------------------- inputs
  if (deps.length === 0) {
    add({
      ruleId: 'no-dependency-data',
      title: 'No dependency information was provided',
      severity: 'medium',
      category: 'verification',
      component: 'Project manifest',
      explanation:
        'AccelGuard cannot compare the project with the target environment because no dependency information is available. The result is not evidence of compatibility.',
      evidence: ['Dependency list is empty', `Inspection method: ${profile.inspection.method}`],
      nextStep: 'Provide a requirements.txt / pyproject.toml, paste dependencies manually, or inspect a public GitHub repository.',
      confidence: 'unknown',
      status: 'unknown',
    });
  }

  if (deps.length > 0 && signals.frameworks.length === 0) {
    add({
      ruleId: 'no-framework-detected',
      title: 'No supported AI framework was detected',
      severity: 'medium',
      category: 'verification',
      component: depList(deps.slice(0, 6)) || 'Dependencies',
      explanation:
        'The manifest does not contain a framework in the AccelGuard catalog (PyTorch, TensorFlow, JAX, ONNX Runtime, OpenVINO, PaddlePaddle, MXNet). Framework-level compatibility could not be evaluated.',
      evidence: [`${deps.length} dependencies parsed`, `Recognized components: ${signals.items.length}`],
      nextStep: 'Confirm the actual training/inference framework and add it to the dependency list, or verify framework usage manually.',
      confidence: 'medium',
      status: 'unknown',
    });
  }

  // -------------------------------------------------------- PyTorch builds
  const torch = torchDep(profile);
  const torchBuild = localBuildTag(torch);
  const torchBuildText = torch?.spec || torch?.raw || 'no local build tag';

  if (torch && torchBuild === 'cuda' && !isNvidia) {
    add({
      ruleId: 'torch-cuda-build-on-non-nvidia',
      title: 'PyTorch CUDA build targets a different GPU backend',
      severity: 'critical',
      category: 'backend',
      component: `${torch.name}${torch.spec}`,
      explanation:
        'This project pins a CUDA-built PyTorch wheel. CUDA wheels link against NVIDIA runtime libraries and do not expose AMD ROCm or Intel XPU devices. The project must use a target-native PyTorch build instead.',
      evidence: [
        `${torch.name}${torch.spec ? ` ${torch.spec}` : ''}`,
        `Local build tag detected: CUDA (${torchBuildText})`,
        `Target GPU backend: ${vName}`,
      ],
      nextStep: isAmd
        ? 'Replace the CUDA wheel with a ROCm-enabled PyTorch build matching the target ROCm version.'
        : isIntel
          ? 'Replace the CUDA wheel with an XPU-enabled PyTorch build (or a CPU build for fallback) and verify operator coverage.'
          : 'Replace the CUDA wheel with a CPU build; GPU execution is not available on this target.',
      confidence: 'high',
      status: 'issue',
      mitigation: mitigation({
        strategy: 'select-backend',
        summary: isAmd
          ? 'Install a ROCm-enabled PyTorch build for the target environment.'
          : isIntel
            ? 'Install an XPU-enabled PyTorch build for the target environment.'
            : 'Install a CPU-only PyTorch build for this target.',
        steps: [
          isAmd
            ? 'Remove the pinned CUDA wheel from the manifest.'
            : isIntel
              ? 'Remove the pinned CUDA wheel from the manifest.'
              : 'Remove the pinned CUDA wheel from the manifest.',
          isAmd
            ? 'Install PyTorch from the ROCm wheel index matching the configured ROCm version.'
            : isIntel
              ? 'Install a PyTorch XPU build compatible with the configured XPU/oneAPI stack.'
              : 'Install the CPU-only PyTorch wheel.',
          'Re-run AccelGuard and then a small smoke test on the target host.',
        ],
        impact: 'Required before any target-native GPU execution can be attempted.',
        tradeoff: 'Wheel availability, operator coverage, and performance differ from the original CUDA environment.',
        effort: 'medium',
      }),
    });
  }

  if (torch && torchBuild === 'rocm' && !isAmd) {
    add({
      ruleId: 'torch-rocm-build-on-non-amd',
      title: 'PyTorch ROCm build targets AMD hardware',
      severity: isCpu ? 'high' : 'critical',
      category: 'backend',
      component: `${torch.name}${torch.spec}`,
      explanation:
        'This PyTorch wheel is built for AMD ROCm. It cannot use NVIDIA CUDA or Intel XPU devices, and GPU execution is unavailable on a CPU-only target.',
      evidence: [`${torch.name} ${torch.spec}`, 'Local build tag detected: ROCm', `Target GPU backend: ${vName}`],
      nextStep: 'Install the PyTorch build that matches the target backend, then re-run the analysis.',
      confidence: 'high',
      status: 'issue',
      mitigation: mitigation({
        strategy: 'select-backend',
        summary: 'Replace the ROCm wheel with a build for the target backend.',
        steps: [
          'Remove the ROCm wheel pin from the dependency manifest.',
          'Install the CUDA, XPU, or CPU PyTorch build appropriate for the target.',
          'Verify device visibility with a minimal tensor test.',
        ],
        impact: 'Required to use the target accelerator.',
        tradeoff: 'Custom kernels compiled against ROCm will also need rebuilding.',
        effort: 'medium',
      }),
    });
  }

  if (torch && torchBuild === 'xpu' && !isIntel) {
    add({
      ruleId: 'torch-xpu-build-on-non-intel',
      title: 'PyTorch XPU build targets Intel hardware',
      severity: isCpu ? 'high' : 'critical',
      category: 'backend',
      component: `${torch.name}${torch.spec}`,
      explanation:
        'This PyTorch wheel is built for Intel XPU. It is not expected to expose NVIDIA CUDA or AMD ROCm devices.',
      evidence: [`${torch.name} ${torch.spec}`, 'Local build tag detected: XPU', `Target GPU backend: ${vName}`],
      nextStep: 'Install the PyTorch build for the target backend and re-run the analysis.',
      confidence: 'high',
      status: 'issue',
      mitigation: mitigation({
        strategy: 'select-backend',
        summary: 'Replace the XPU wheel with a target-native build.',
        steps: ['Remove the XPU wheel pin.', 'Install the target-native PyTorch build.', 'Verify device visibility.'],
        impact: 'Required to use the target accelerator.',
        tradeoff: 'Rebuild and retest required; performance characteristics change.',
        effort: 'medium',
      }),
    });
  }

  if (torch) {
    if (isIntel) {
      const targetTorch = parseVersion(target.torchVersion);
      const tooOld = targetTorch ? targetTorch.major < 2 || (targetTorch.major === 2 && targetTorch.minor < 4) : false;
      add({
        ruleId: 'torch-intel-xpu-support',
        title: tooOld ? 'Target PyTorch version predates expected XPU support' : 'PyTorch XPU support depends on build and version',
        severity: tooOld ? 'high' : target.torchVersion ? 'low' : 'medium',
        category: 'framework',
        component: 'PyTorch',
        explanation: tooOld
          ? `The target reports PyTorch ${target.torchVersion}. Upstream Intel XPU support is tied to newer PyTorch releases; older versions are not expected to include an XPU backend. Verify the exact vendor build before relying on this.`
          : 'PyTorch can potentially use Intel GPUs through an XPU-enabled build, but availability depends on the exact PyTorch version, wheel, driver, and operator coverage. A CUDA build will not use the Intel GPU.',
        evidence: [
          `Project PyTorch: ${torch.spec || 'unspecified'}`,
          `Target PyTorch: ${target.torchVersion || 'not specified'}`,
          `Target XPU stack: ${target.xpuVersion || 'not specified'}`,
        ],
        nextStep: 'Install a known XPU-enabled PyTorch build on the target and run a minimal device + operator smoke test.',
        confidence: 'medium',
        status: 'unknown',
        mitigation: mitigation({
          strategy: 'manual-verification',
          summary: 'Verify XPU-enabled PyTorch and operator coverage on the actual host.',
          steps: [
            'Confirm the installed PyTorch build reports an XPU device (torch.xpu.is_available()).',
            'Run representative model operators on the target, not only tensor allocation.',
            'Record unsupported operators that fall back to CPU.',
          ],
          impact: 'Converts an unknown into an evidence-based result for this host.',
          tradeoff: 'Requires access to the target machine; performance may vary by operator.',
          effort: 'medium',
        }),
      });
    }

    if (isAmd) {
      const rocmTag = rocmTagVersion(torchBuildText);
      if (!target.rocmVersion) {
        add({
          ruleId: 'torch-amd-rocm-missing',
          title: 'ROCm runtime version is missing for the AMD target',
          severity: 'medium',
          category: 'runtime',
          component: 'Target environment',
          explanation:
            'AMD GPU support in PyTorch depends on a ROCm-enabled wheel and a compatible ROCm runtime. The target configuration does not state a ROCm version, so alignment cannot be checked.',
          evidence: [`Project PyTorch: ${torch.spec || 'unspecified'}`, 'Target ROCm version: not specified'],
          nextStep: 'Record the installed ROCm version and install the matching PyTorch ROCm wheel.',
          confidence: 'high',
          status: 'unknown',
        });
      } else if (rocmTag) {
        const comparison = rocmVersionsCompatible(rocmTag, target.rocmVersion);
        add({
          ruleId: 'torch-amd-rocm-alignment',
          title:
            comparison === 'match'
              ? 'PyTorch ROCm build appears aligned with target runtime'
              : comparison === 'major-mismatch'
                ? 'PyTorch ROCm build major version differs from target runtime'
                : 'PyTorch ROCm build minor version differs from target runtime',
          severity: comparison === 'major-mismatch' ? 'high' : comparison === 'minor-mismatch' ? 'medium' : 'low',
          category: 'runtime',
          component: 'PyTorch / ROCm',
          explanation:
            comparison === 'match'
              ? 'The local ROCm build tag on the PyTorch dependency matches the target ROCm major/minor version. This is a useful signal, not a guarantee of operator support.'
              : 'The PyTorch wheel was built for a different ROCm version than the target reports. Reinstall the wheel that matches the target ROCm stack, then retest.',
          evidence: [`PyTorch build: ${torchBuildText}`, `Target ROCm: ${target.rocmVersion}`],
          nextStep:
            comparison === 'match'
              ? 'Proceed with a smoke test on the target GPU.'
              : 'Install the PyTorch ROCm wheel matching the target ROCm version.',
          confidence: comparison === 'match' ? 'medium' : 'high',
          status: comparison === 'match' ? 'pass' : comparison === 'minor-mismatch' ? 'unknown' : 'issue',
        });
      } else {
        add({
          ruleId: 'torch-amd-build-unknown',
          title: 'A ROCm-specific PyTorch build is required',
          severity: 'medium',
          category: 'framework',
          component: 'PyTorch',
          explanation:
            'No ROCm build tag was found on the PyTorch requirement. A generic or CUDA wheel will not use the AMD GPU; the installed build must target ROCm.',
          evidence: [`Project PyTorch: ${torch.spec || 'unspecified'}`, 'No +rocm local version tag detected'],
          nextStep: 'Select a ROCm-enabled PyTorch wheel matching the target ROCm runtime.',
          confidence: 'medium',
          status: 'unknown',
        });
      }
    }

    if (isNvidia) {
      if (!target.cudaVersion) {
        add({
          ruleId: 'torch-nvidia-cuda-missing',
          title: 'CUDA runtime version is missing for the NVIDIA target',
          severity: 'medium',
          category: 'runtime',
          component: 'Target environment',
          explanation:
            'The target is NVIDIA, but no CUDA version was provided. PyTorch wheel alignment with the installed driver/runtime cannot be assessed.',
          evidence: ['Target vendor: NVIDIA', 'CUDA version: not specified'],
          nextStep: 'Record the CUDA runtime version (or the driver-supported CUDA version) and re-run the analysis.',
          confidence: 'high',
          status: 'unknown',
        });
      } else if (torchBuild === 'cuda') {
        const tag = cudaTagVersion(torchBuildText);
        if (tag) {
          const comparison = cudaVersionsCompatible(tag, target.cudaVersion);
          add({
            ruleId: 'torch-nvidia-cuda-alignment',
            title:
              comparison === 'match'
                ? 'PyTorch CUDA build aligns with target CUDA runtime'
                : comparison === 'major-mismatch'
                  ? 'PyTorch CUDA build major version differs from target runtime'
                  : 'PyTorch CUDA build minor version differs from target runtime',
            severity: comparison === 'match' ? 'low' : comparison === 'major-mismatch' ? 'high' : 'medium',
            category: 'runtime',
            component: 'PyTorch / CUDA',
            explanation:
              comparison === 'match'
                ? 'The CUDA local version tag on PyTorch matches the target CUDA major/minor version. Driver compatibility and operator behavior still require a runtime smoke test.'
                : 'The PyTorch wheel was built for a different CUDA version than the target reports. NVIDIA drivers are generally backward compatible within a major version, but the pairing must be verified before relying on it.',
            evidence: [`PyTorch build: ${torchBuildText}`, `Target CUDA: ${target.cudaVersion}`],
            nextStep:
              comparison === 'match'
                ? 'Run a small CUDA tensor and operator smoke test on the target.'
                : 'Install the PyTorch CUDA wheel that matches the target runtime, or verify the existing wheel on the actual driver.',
            confidence: 'medium',
            status: comparison === 'match' ? 'pass' : 'unknown',
          });
        }
      } else if (torchBuild === 'cpu') {
        add({
          ruleId: 'torch-cpu-build-on-gpu-target',
          title: 'CPU-only PyTorch build on a GPU target',
          severity: 'medium',
          category: 'backend',
          component: `${torch.name}${torch.spec}`,
          explanation:
            'The pinned PyTorch wheel is a CPU build. The NVIDIA GPU will not be used even if the driver and CUDA runtime are present.',
          evidence: [`${torch.name} ${torch.spec}`, 'Local build tag: CPU', `Target: ${vName}`],
          nextStep: 'Install a CUDA-enabled PyTorch wheel if GPU acceleration is required.',
          confidence: 'high',
          status: 'issue',
        });
      }
    }

    if (isCpu) {
      if (torchBuild === 'cuda' || torchBuild === 'rocm' || torchBuild === 'xpu') {
        add({
          ruleId: 'torch-gpu-build-on-cpu-target',
          title: 'GPU-specific PyTorch build on a CPU-only target',
          severity: 'high',
          category: 'backend',
          component: `${torch.name}${torch.spec}`,
          explanation:
            'The project pins a GPU-specific PyTorch wheel, but the target has no GPU runtime. Import may succeed, while device-specific code paths will fail or fall back to CPU.',
          evidence: [`${torch.name} ${torch.spec}`, `Detected build tag: ${torchBuild.toUpperCase()}`, 'Target: CPU-only'],
          nextStep: 'Install a CPU PyTorch wheel and test a representative workload for acceptable performance.',
          confidence: 'high',
          status: 'issue',
          mitigation: mitigation({
            strategy: 'cpu-fallback',
            summary: 'Use CPU PyTorch as an explicit fallback, not an equivalent replacement.',
            steps: [
              'Install the CPU-only PyTorch wheel.',
              'Force device selection to CPU and disable CUDA/XPU-only code paths.',
              'Measure runtime and memory on a representative sample.',
            ],
            impact: 'Makes the project runnable without GPU hardware.',
            tradeoff: 'Likely much slower; some GPU-only operators may be unavailable.',
            effort: 'medium',
          }),
        });
      } else if (torchBuild === 'cpu') {
        add({
          ruleId: 'torch-cpu-build-pass',
          title: 'PyTorch CPU build matches a CPU-only target',
          severity: 'info',
          category: 'framework',
          component: 'PyTorch',
          explanation: 'The pinned PyTorch build is CPU-targeted, which is consistent with the selected CPU-only environment.',
          evidence: [`${torch.name} ${torch.spec}`],
          nextStep: 'Confirm performance expectations for the workload on CPU.',
          confidence: 'medium',
          status: 'pass',
        });
      } else {
        add({
          ruleId: 'torch-cpu-build-unknown',
          title: 'PyTorch build type is not specified for a CPU-only target',
          severity: 'low',
          category: 'framework',
          component: 'PyTorch',
          explanation:
            'The dependency does not include a local build tag, so AccelGuard cannot tell whether this is a CPU wheel or a GPU-specific wheel. A GPU wheel may import but cannot use an accelerator on this target.',
          evidence: [`${torch.name}${torch.spec ? ` ${torch.spec}` : ''}`, 'No +cpu / +cu / +rocm build tag detected'],
          nextStep: 'Confirm the installed PyTorch build is CPU-targeted, or pin an explicit +cpu wheel.',
          confidence: 'medium',
          status: 'unknown',
        });
      }
    }
  }

  // ----------------------------------------------------------- TensorFlow
  if (signals.frameworks.includes('tensorflow')) {
    const tfGpu = hasDep(deps, ['tensorflow-gpu']);
    if (isAmd) {
      add({
        ruleId: 'tensorflow-amd-backend',
        title: 'Standard TensorFlow GPU support targets NVIDIA, not AMD ROCm',
        severity: 'high',
        category: 'backend',
        component: 'TensorFlow',
        explanation:
          'Upstream TensorFlow GPU wheels are built for NVIDIA CUDA/cuDNN. Standard wheels are not expected to use AMD ROCm devices; a CPU fallback or a different framework is the practical path unless a verified community build is available.',
        evidence: [`TensorFlow detected${tfGpu ? ' (tensorflow-gpu)' : ''}`, 'Target backend: AMD ROCm'],
        nextStep: 'Plan for CPU execution or verify a maintained ROCm TensorFlow build for the exact version before committing.',
        confidence: 'medium',
        status: 'issue',
        mitigation: mitigation({
          strategy: 'cpu-fallback',
          summary: 'Run TensorFlow on CPU or replace it with a ROCm-supported framework.',
          steps: [
            'Install the standard TensorFlow package and force CPU execution.',
            'Benchmark a representative training/inference step.',
            'If GPU acceleration is mandatory, evaluate PyTorch ROCm or ONNX Runtime ROCm paths instead.',
          ],
          impact: 'Provides a runnable path without NVIDIA hardware.',
          tradeoff: 'CPU performance may be unacceptable; framework migration is significant.',
          effort: 'high',
        }),
      });
    } else if (isIntel) {
      add({
        ruleId: 'tensorflow-intel-backend',
        title: 'TensorFlow on Intel GPUs needs an Intel-specific extension',
        severity: 'medium',
        category: 'backend',
        component: 'TensorFlow',
        explanation:
          'Standard TensorFlow GPU wheels target CUDA. Intel acceleration depends on Intel Extension for TensorFlow for specific version combinations; otherwise execution falls back to CPU. Verify the supported matrix for the installed versions.',
        evidence: [`TensorFlow detected${tfGpu ? ' (tensorflow-gpu)' : ''}`, `Target XPU stack: ${target.xpuVersion || 'not specified'}`],
        nextStep: 'Check Intel Extension for TensorFlow support for this TF/Python version, or plan a CPU fallback.',
        confidence: 'medium',
        status: 'unknown',
        mitigation: mitigation({
          strategy: 'manual-verification',
          summary: 'Verify Intel Extension for TensorFlow support before relying on XPU acceleration.',
          steps: [
            'Check the extension version matrix for the project TensorFlow version.',
            'Run a minimal device-placement test on the target.',
            'Fall back to CPU if the extension does not support the model operators.',
          ],
          impact: 'Prevents assuming GPU acceleration that may not exist.',
          tradeoff: 'Extra environment work; operator coverage may be incomplete.',
          effort: 'medium',
        }),
      });
    } else if (isNvidia) {
      add({
        ruleId: 'tensorflow-nvidia-matrix',
        title: 'TensorFlow GPU support requires a matching CUDA/cuDNN matrix',
        severity: target.cudaVersion ? 'low' : 'medium',
        category: 'runtime',
        component: 'TensorFlow',
        explanation:
          'TensorFlow GPU builds are tied to specific CUDA and cuDNN versions. The dependency list alone does not prove that the installed TensorFlow, CUDA, cuDNN, and driver versions are mutually supported.',
        evidence: [
          `TensorFlow detected${tfGpu ? ' (tensorflow-gpu)' : ''}`,
          `Target CUDA: ${target.cudaVersion || 'not specified'}`,
          'cuDNN version: not provided',
        ],
        nextStep: 'Verify the TensorFlow version against its official CUDA/cuDNN test matrix and run a GPU smoke test.',
        confidence: 'medium',
        status: 'unknown',
      });
    } else if (isCpu && tfGpu) {
      add({
        ruleId: 'tensorflow-gpu-on-cpu',
        title: 'GPU TensorFlow package on a CPU-only target',
        severity: 'medium',
        category: 'backend',
        component: 'tensorflow-gpu',
        explanation: 'The GPU package is pinned but the target has no GPU runtime. Use the standard CPU package instead.',
        evidence: ['tensorflow-gpu detected', 'Target: CPU-only'],
        nextStep: 'Replace tensorflow-gpu with tensorflow (CPU).',
        confidence: 'high',
        status: 'issue',
      });
    }
  }

  // ------------------------------------------------------------------ JAX
  if (signals.frameworks.includes('jax')) {
    const jaxDep = hasDep(deps, ['jax', 'jaxlib']);
    const jaxRaw = jaxDep?.raw || jaxDep?.spec || 'jax';
    if ((signals.cuda || /cuda/i.test(jaxRaw)) && !isNvidia) {
      add({
        ruleId: 'jax-cuda-extra-non-nvidia',
        title: 'JAX CUDA extras target NVIDIA hardware',
        severity: isCpu ? 'high' : 'high',
        category: 'backend',
        component: `${jaxDep?.name || 'jax'}${jaxDep?.spec || ''}`,
        explanation:
          'The JAX installation selects CUDA plugins/extras. JAX uses a backend plugin model, so the target requires an appropriate ROCm plugin (where supported) or CPU execution; CUDA extras will not use this GPU.',
        evidence: [`JAX requirement: ${jaxRaw}`, `Target backend: ${vName}`],
        nextStep: isAmd
          ? 'Check whether a ROCm JAX plugin supports the target and JAX version; otherwise plan for CPU execution.'
          : isIntel
            ? 'Verify whether the JAX version has a supported XPU plugin; otherwise plan for CPU execution.'
            : 'Install the CPU JAX build for this target.',
        confidence: 'medium',
        status: 'issue',
        mitigation: mitigation({
          strategy: 'select-backend',
          summary: 'Select a JAX backend plugin supported by the target.',
          steps: [
            'Remove CUDA-specific JAX extras from the target environment.',
            'Check the JAX documentation for a supported target plugin and version.',
            'If no plugin exists, run the workload on CPU and measure feasibility.',
          ],
          impact: 'Avoids installing CUDA-only JAX components on the wrong backend.',
          tradeoff: 'Backend plugin support may lag the main JAX release; CPU may be slow.',
          effort: 'medium',
        }),
      });
    } else if (isIntel) {
      add({
        ruleId: 'jax-intel-support',
        title: 'JAX XPU support is not part of the standard stack',
        severity: 'medium',
        category: 'framework',
        component: 'JAX',
        explanation:
          'Standard JAX wheels target CPU and NVIDIA GPU execution. Intel XPU acceleration depends on a supported plugin, which is not assumed here.',
        evidence: [`JAX requirement: ${jaxRaw}`, `Target XPU: ${target.xpuVersion || 'not specified'}`],
        nextStep: 'Verify plugin availability for the exact JAX version, or use CPU execution for validation.',
        confidence: 'medium',
        status: 'unknown',
      });
    } else if (isAmd && !signals.rocm) {
      add({
        ruleId: 'jax-amd-plugin',
        title: 'JAX on AMD requires a ROCm backend plugin',
        severity: 'medium',
        category: 'framework',
        component: 'JAX',
        explanation:
          'The project does not declare a ROCm JAX plugin. The default installation may fall back to CPU or fail to see the AMD GPU.',
        evidence: [`JAX requirement: ${jaxRaw}`, 'No ROCm JAX plugin detected'],
        nextStep: 'Check ROCm JAX plugin support for the target, or explicitly plan a CPU fallback.',
        confidence: 'medium',
        status: 'unknown',
      });
    } else if (isNvidia && !target.cudaVersion) {
      add({
        ruleId: 'jax-nvidia-cuda-missing',
        title: 'CUDA runtime information is missing for the JAX target',
        severity: 'medium',
        category: 'runtime',
        component: 'JAX / CUDA',
        explanation: 'The target is NVIDIA but no CUDA version is configured, so JAX plugin alignment cannot be assessed.',
        evidence: [`JAX requirement: ${jaxRaw}`, 'Target CUDA: not specified'],
        nextStep: 'Record the CUDA runtime version and verify JAX GPU visibility on the host.',
        confidence: 'high',
        status: 'unknown',
      });
    }
  }

  // --------------------------------------------------------- ONNX Runtime
  const ortGpu = hasDep(deps, ['onnxruntime-gpu']);
  const ortOpenvino = hasDep(deps, ['onnxruntime-openvino']);
  if (ortGpu) {
    if (!isNvidia) {
      add({
        ruleId: 'onnxruntime-gpu-non-nvidia',
        title: 'ONNX Runtime GPU package requires a CUDA execution provider',
        severity: isCpu ? 'high' : 'high',
        category: 'backend',
        component: `${ortGpu.name}${ortGpu.spec}`,
        explanation:
          'The onnxruntime-gpu package ships CUDA/TensorRT execution providers. It will not use AMD ROCm or Intel XPU directly; a different ONNX Runtime build/execution provider is required for the target.',
        evidence: [`${ortGpu.name} ${ortGpu.spec}`, `Target backend: ${vName}`],
        nextStep: isIntel
          ? 'Use onnxruntime-openvino for Intel acceleration, or the CPU package for a portable fallback.'
          : isAmd
            ? 'Use a ROCm-enabled ONNX Runtime build if available for the target, otherwise CPU execution.'
            : 'Use the CPU onnxruntime package.',
        confidence: 'high',
        status: 'issue',
        mitigation: mitigation({
          strategy: 'replace-component',
          summary: isIntel ? 'Switch to the OpenVINO or CPU ONNX Runtime package.' : 'Switch to a target-appropriate ONNX Runtime build.',
          steps: [
            isIntel ? 'Install onnxruntime-openvino (or onnxruntime for CPU).' : 'Install the target-appropriate ONNX Runtime build.',
            'Select the matching execution provider explicitly in application code.',
            'Validate model operator coverage and numerical output.',
          ],
          impact: 'Restores inference on the target backend.',
          tradeoff: 'Execution provider coverage and performance differ; some models may fall back to CPU.',
          effort: 'low',
        }),
      });
    }
  }
  if (ortOpenvino && !isIntel) {
    add({
      ruleId: 'onnxruntime-openvino-non-intel',
      title: 'OpenVINO execution provider is Intel-specific',
      severity: 'low',
      category: 'backend',
      component: `${ortOpenvino.name}${ortOpenvino.spec}`,
      explanation:
        'The OpenVINO execution provider targets Intel hardware. It may still run on CPU, but Intel GPU acceleration is not available on this target.',
      evidence: [`${ortOpenvino.name} ${ortOpenvino.spec}`, `Target backend: ${vName}`],
      nextStep: 'Use the CPU or target-native ONNX Runtime package if inference must run on this environment.',
      confidence: 'medium',
      status: 'unknown',
    });
  }

  if (signals.frameworks.includes('openvino') && !isIntel) {
    add({
      ruleId: 'openvino-non-intel',
      title: 'OpenVINO acceleration is Intel-specific',
      severity: 'low',
      category: 'backend',
      component: 'OpenVINO',
      explanation:
        'OpenVINO can execute on CPU, but its GPU/NPU acceleration path targets Intel devices. On a non-Intel GPU target, expect CPU execution or an unsupported device plugin.',
      evidence: ['OpenVINO detected', `Target backend: ${vName}`],
      nextStep: 'Confirm whether CPU execution meets the workload requirements, or choose a target-native inference stack.',
      confidence: 'medium',
      status: 'unknown',
    });
  }

  // --------------------------------------------------------------- Triton
  if (signals.triton && !isNvidia) {
    const tritonDep = hasDep(deps, ['triton', 'pytorch-triton', 'pytorch-triton-rocm']);
    add({
      ruleId: 'triton-non-nvidia',
      title: 'Triton kernels are NVIDIA-oriented',
      severity: 'high',
      category: 'custom-kernel',
      component: tritonDep ? `${tritonDep.name}${tritonDep.spec}` : 'Triton',
      explanation:
        'Upstream Triton is primarily developed and shipped for NVIDIA GPUs. AMD has community/forked Triton support in some stacks, while Intel XPU support is not expected through the standard package. Kernels may fail to compile or may not be used.',
      evidence: [`Triton dependency: ${tritonDep?.name || 'detected'}`, `Target backend: ${vName}`],
      nextStep: 'Disable Triton-based kernels and test an eager/portable implementation; verify any vendor-specific Triton fork before relying on it.',
      confidence: 'medium',
      status: 'issue',
      mitigation: mitigation({
        strategy: 'disable-optimization',
        summary: 'Disable Triton kernel paths and use a portable implementation.',
        steps: [
          'Add a configuration switch that avoids importing/compiling Triton kernels.',
          'Use eager PyTorch or vendor library implementations for the affected operators.',
          'Benchmark the fallback to quantify the performance cost.',
        ],
        impact: 'Removes a likely compile/runtime failure point.',
        tradeoff: 'Performance may drop where custom fused kernels were important.',
        effort: 'medium',
      }),
    });
  }

  // --------------------------------------------------- CUDA-only packages
  const cudaItems = signals.items.filter(
    (item) => item.vendor === 'cuda' && item.kind !== 'extension' && item.kind !== 'framework' && item.key !== 'triton' && item.key !== 'pytorch-triton',
  );
  if (cudaItems.length > 0 && !isNvidia) {
    add({
      ruleId: 'cuda-runtime-packages-wrong-backend',
      title: 'CUDA-only runtime packages target the wrong backend',
      severity: isCpu ? 'critical' : 'high',
      category: 'backend',
      component: unique(cudaItems.map((item) => item.label)).join(', '),
      explanation:
        'These packages depend on NVIDIA CUDA libraries. They are not expected to import or run on a non-NVIDIA GPU stack without an alternative implementation or a CPU fallback.',
      evidence: cudaItems.map((item) => item.evidence),
      nextStep: 'Replace each CUDA-only package with a target-supported alternative, or remove it if the functionality is optional.',
      confidence: 'high',
      status: 'issue',
      mitigation: mitigation({
        strategy: 'replace-component',
        summary: 'Replace or isolate CUDA-only runtime dependencies.',
        steps: [
          'Identify where each package is used in the project.',
          'Choose a target-native alternative or an optional CPU path.',
          'Keep vendor-specific dependencies in separate optional dependency groups.',
          'Re-run AccelGuard after the dependency changes.',
        ],
        impact: 'Removes hard CUDA imports from the target environment.',
        tradeoff: 'Some functionality may not have an equivalent; code changes may be required.',
        effort: 'medium',
      }),
    });
  }

  // ------------------------------------------------- custom CUDA kernels
  const extensionItems = signals.items.filter((item) => item.kind === 'extension');
  const cuFilesLimitation = profile.inspection.limitations.find((line) => /\.cu|cuda source|CUDA source/i.test(line));
  if (signals.customExtensions) {
    const evidence = unique([
      ...extensionItems.map((item) => item.evidence),
      ...(cuFilesLimitation ? [cuFilesLimitation] : []),
      ...(profile.config.usesCustomCudaExtension ? ['Project configuration declares a custom CUDA extension'] : []),
    ]);
    if (!isNvidia) {
      add({
        ruleId: 'custom-cuda-extension-non-nvidia',
        title: 'Custom CUDA extensions are not portable to this target',
        severity: 'critical',
        category: 'custom-kernel',
        component: extensionItems.map((item) => item.label).join(', ') || 'Custom CUDA extension',
        explanation:
          'Custom CUDA kernels are compiled against NVIDIA toolchains and the CUDA programming model. They require a target-native rewrite, a vendor-provided alternative, or an optional CPU path; a wheel install alone will not make them work on this backend.',
        evidence,
        nextStep: 'Disable or replace custom kernels for the target, then verify a fallback path on representative inputs.',
        confidence: 'high',
        status: 'issue',
        mitigation: mitigation({
          strategy: 'disable-optimization',
          summary: 'Disable custom CUDA kernels and provide a portable fallback.',
          steps: [
            'Locate the import/build path for the extension and gate it behind a feature flag.',
            'Use a framework-native or CPU implementation for correctness testing.',
            'Port the kernel only if profiling shows it is essential on the target.',
            'Document the performance difference before enabling the fallback in production.',
          ],
          impact: 'Allows the project to run without compiling CUDA code on the target.',
          tradeoff: 'Potentially significant performance loss; some kernels may have no direct equivalent.',
          effort: 'high',
        }),
      });
    } else {
      add({
        ruleId: 'custom-cuda-extension-nvidia',
        title: 'Custom CUDA extension requires a matching build toolchain',
        severity: 'low',
        category: 'custom-kernel',
        component: extensionItems.map((item) => item.label).join(', ') || 'Custom CUDA extension',
        explanation:
          'The target is NVIDIA, so CUDA extensions are relevant, but they must be compiled against the target CUDA toolkit and GPU architecture. Prebuilt wheels may not match the target runtime.',
        evidence,
        nextStep: 'Build the extension on the target with the matching CUDA toolkit and run the project test suite.',
        confidence: 'medium',
        status: 'unknown',
      });
    }
  }

  // ---------------------------------------------- NVIDIA-oriented libraries
  const nvidiaOnlyItems = signals.items.filter((item) => ['bitsandbytes', 'vllm', 'deepspeed'].includes(item.key));
  if (nvidiaOnlyItems.length > 0 && !isNvidia) {
    add({
      ruleId: 'nvidia-only-library',
      title: 'NVIDIA-oriented libraries may lack target backend support',
      severity: 'high',
      category: 'backend',
      component: unique(nvidiaOnlyItems.map((item) => item.label)).join(', '),
      explanation:
        'These libraries are primarily built around NVIDIA CUDA kernels and tooling. Availability on AMD ROCm or Intel XPU varies by version and may be partial or unsupported. Verify the exact version and backend before relying on them.',
      evidence: nvidiaOnlyItems.map((item) => item.evidence),
      nextStep: 'Check the library documentation for the target backend, or isolate it behind an optional dependency and provide a fallback.',
      confidence: 'medium',
      status: 'unknown',
      mitigation: mitigation({
        strategy: 'manual-verification',
        summary: 'Verify per-library backend support and isolate optional acceleration.',
        steps: [
          'Check the installed library version against vendor backend support notes.',
          'Move the library into an optional dependency group.',
          'Provide a CPU or framework-native fallback path.',
        ],
        impact: 'Prevents an optional accelerator library from blocking the whole project.',
        tradeoff: 'Feature or performance loss if the library is required.',
        effort: 'medium',
      }),
    });
  }

  // ------------------------------------------------ ROCm / XPU / SYCL deps
  const rocmItems = signals.items.filter((item) => item.vendor === 'rocm');
  if (rocmItems.length > 0 && !isAmd) {
    add({
      ruleId: 'rocm-package-non-amd',
      title: 'ROCm-specific dependencies target AMD hardware',
      severity: 'high',
      category: 'backend',
      component: unique(rocmItems.map((item) => item.label)).join(', '),
      explanation: 'These dependencies are built for AMD ROCm and are not expected to work with the selected GPU backend.',
      evidence: rocmItems.map((item) => item.evidence),
      nextStep: 'Replace or remove ROCm-specific dependencies for this target.',
      confidence: 'high',
      status: 'issue',
    });
  }

  const xpuItems = signals.items.filter((item) => item.vendor === 'xpu' && !signals.frameworks.includes('openvino'));
  if (xpuItems.length > 0 && !isIntel) {
    add({
      ruleId: 'xpu-package-non-intel',
      title: 'Intel XPU dependencies target Intel hardware',
      severity: 'high',
      category: 'backend',
      component: unique(xpuItems.map((item) => item.label)).join(', '),
      explanation: 'Intel extension packages are tied to Intel XPU/oneAPI runtimes and are not expected to accelerate a non-Intel target.',
      evidence: xpuItems.map((item) => item.evidence),
      nextStep: 'Remove the Intel extension and use a target-native framework build.',
      confidence: 'high',
      status: 'issue',
    });
  }

  const syclItems = signals.items.filter((item) => item.vendor === 'sycl');
  if (syclItems.length > 0 && !isIntel) {
    add({
      ruleId: 'sycl-package-non-intel',
      title: 'SYCL dependencies require an Intel oneAPI runtime',
      severity: 'high',
      category: 'backend',
      component: unique(syclItems.map((item) => item.label)).join(', '),
      explanation: 'SYCL packages depend on a oneAPI runtime and Intel device stack. They are not expected to work unchanged on this target.',
      evidence: syclItems.map((item) => item.evidence),
      nextStep: 'Remove the SYCL path or provide a target-native implementation.',
      confidence: 'high',
      status: 'issue',
    });
  }

  // -------------------------------------------------- framework portability
  const otherFrameworks = signals.frameworks.filter((framework) => ['paddle', 'mxnet'].includes(framework));
  if (otherFrameworks.length > 0 && !isNvidia) {
    add({
      ruleId: 'framework-backend-uncertain',
      title: 'Framework backend support on this target is uncertain',
      severity: 'medium',
      category: 'framework',
      component: otherFrameworks.join(', '),
      explanation:
        'The detected framework has limited documented support outside its primary GPU backend. The rule engine cannot confirm compatibility for this target.',
      evidence: [`Detected frameworks: ${otherFrameworks.join(', ')}`, `Target backend: ${vName}`],
      nextStep: 'Check the framework vendor documentation for this backend and run a minimal device test.',
      confidence: 'low',
      status: 'unknown',
    });
  }

  // ------------------------------------------------------------ Python/version
  const pyCheck = pythonCompatibility(target.pythonVersion, target.torchVersion);
  if (torch && pyCheck.status === 'mismatch') {
    add({
      ruleId: 'python-torch-version-window',
      title: 'Python version may be outside the PyTorch wheel window',
      severity: 'high',
      category: 'version',
      component: `Python ${target.pythonVersion} / PyTorch ${target.torchVersion}`,
      explanation: pyCheck.detail,
      evidence: [`Target Python: ${target.pythonVersion}`, `Target PyTorch: ${target.torchVersion}`],
      nextStep: 'Choose a Python version supported by the target PyTorch build, or select a different PyTorch release.',
      confidence: 'medium',
      status: 'issue',
      mitigation: mitigation({
        strategy: 'isolate-dependencies',
        summary: 'Align Python and PyTorch versions inside an isolated environment.',
        steps: [
          'Create a fresh virtual environment with a supported Python version.',
          'Install the target PyTorch wheel.',
          'Reinstall project dependencies from a lockfile to avoid drift.',
        ],
        impact: 'Avoids install-time failures and unsupported ABI combinations.',
        tradeoff: 'May require updating other dependencies pinned to the old Python version.',
        effort: 'medium',
      }),
    });
  }

  // ------------------------------------------------------ target completeness
  const missing = missingEnvFields(target);
  if (missing.length > 0 && deps.length > 0) {
    const importantMissing = missing.some((field) => ['cudaVersion', 'rocmVersion', 'xpuVersion', 'torchVersion', 'pythonVersion'].includes(field.key));
    add({
      ruleId: 'target-environment-incomplete',
      title: 'Target environment information is incomplete',
      severity: importantMissing ? 'medium' : 'low',
      category: 'verification',
      component: 'Target environment',
      explanation:
        'Some environment fields are missing. AccelGuard can only compare the information it has, and missing values may hide real incompatibilities.',
      evidence: missing.map((field) => `${field.label}: not specified`),
      nextStep: 'Complete the environment profile in Diagnostics, or verify the values on the actual host.',
      confidence: 'high',
      status: 'unknown',
    });
  }

  // Driver/runtime pairing cannot be validated by a static rule engine.
  if (!isCpu && target.driverVersion && ((isNvidia && target.cudaVersion) || (isAmd && target.rocmVersion) || (isIntel && target.xpuVersion))) {
    add({
      ruleId: 'driver-runtime-not-validated',
      title: 'Driver/runtime pairing was not validated',
      severity: 'info',
      category: 'verification',
      component: 'Driver / runtime',
      explanation:
        'The configured driver and vendor runtime versions are recorded, but AccelGuard cannot prove that this driver supports the stated runtime. This must be checked on the target host.',
      evidence: [
        `Driver: ${target.driverVersion}`,
        isNvidia ? `CUDA: ${target.cudaVersion}` : isAmd ? `ROCm: ${target.rocmVersion}` : `XPU: ${target.xpuVersion}`,
      ],
      nextStep: 'Run the vendor diagnostics command (nvidia-smi, rocminfo, or xpu-smi) and confirm the runtime reports the expected version.',
      confidence: 'high',
      status: 'unknown',
    });
  }

  // ---------------------------------------------------------- CPU execution
  if (isCpu && signals.gpuRequired) {
    add({
      ruleId: 'gpu-required-cpu-target',
      title: 'Project declares GPU requirements but the target is CPU-only',
      severity: 'critical',
      category: 'backend',
      component: 'Execution environment',
      explanation:
        'The project depends on GPU-specific packages or declares GPU requirements. A CPU-only target can run only the portable subset of the project, and performance may be very different.',
      evidence: ['GPU-required signals detected in the project', 'Target vendor: CPU-only'],
      nextStep: 'Select a GPU target, or explicitly test and document a CPU fallback path.',
      confidence: 'high',
      status: 'issue',
      mitigation: mitigation({
        strategy: 'cpu-fallback',
        summary: 'Treat CPU execution as a scoped fallback with measured limits.',
        steps: [
          'Force CPU device selection and disable GPU-specific code paths.',
          'Test on a representative input subset.',
          'Record runtime and memory; decide whether CPU is acceptable.',
        ],
        impact: 'Provides a no-GPU path for development or small workloads.',
        tradeoff: 'May be unusably slow for training or large inference.',
        effort: 'medium',
      }),
    });
  }

  // --------------------------------------------- distributed / portability
  const deepspeed = hasDep(deps, ['deepspeed']);
  if (profile.config.usesDistributed && !isNvidia && !deepspeed) {
    add({
      ruleId: 'distributed-non-nvidia',
      title: 'Distributed training stack needs target-specific validation',
      severity: 'medium',
      category: 'portability',
      component: 'Distributed configuration',
      explanation:
        'The project declares a distributed training setup. Communication libraries and framework launchers are often tuned for NVIDIA/NCCL; multi-GPU behavior on this target requires separate validation.',
      evidence: ['Project configuration: distributed training enabled', `Target backend: ${vName}`],
      nextStep: 'Verify the target communication backend (RCCL/oneCCL/GlOO) and run a small multi-device job if multi-GPU is required.',
      confidence: 'low',
      status: 'unknown',
    });
  }

  // ------------------------------------------- optional CUDA optimizations
  const optionalCuda = deps.filter((dep) => {
    if (dep.group !== 'optional') return false;
    const item = signals.items.find((entry) => normalizeKey(entry.key) === normalizeKey(dep.name));
    return item?.vendor === 'cuda';
  });
  if (optionalCuda.length > 0) {
    add({
      ruleId: 'optional-cuda-dependency',
      title: 'Optional CUDA-specific dependency may be removable',
      severity: 'info',
      category: 'optimization',
      component: depList(optionalCuda),
      explanation:
        'At least one CUDA-specific dependency is declared in an optional group. If the project has a fallback path, omitting the optional group on the target may avoid a hard failure.',
      evidence: optionalCuda.map((dep) => `${dep.name}${dep.spec} (${dep.source || 'optional group'})`),
      nextStep: 'Check whether the feature requiring this dependency can be disabled, then install only the core dependencies on the target.',
      confidence: 'medium',
      status: 'issue',
      mitigation: mitigation({
        strategy: 'disable-optimization',
        summary: 'Skip the optional CUDA dependency group on the target.',
        steps: [
          'Install core dependencies without the optional group.',
          'Disable the feature flag that imports the CUDA-only package.',
          'Confirm the fallback path produces acceptable results.',
        ],
        impact: 'Reduces install and import failures on non-NVIDIA targets.',
        tradeoff: 'The optional optimization will not be available.',
        effort: 'low',
      }),
    });
  }

  // ---------------------------------------------------------- positive pass
  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const highCount = findings.filter((f) => f.severity === 'high').length;
  if (deps.length > 0 && criticalCount === 0 && highCount === 0) {
    add({
      ruleId: 'no-blocking-mismatch',
      title: 'No blocking backend mismatch detected by current rules',
      severity: 'info',
      category: 'verification',
      component: 'Rule engine',
      explanation:
        'The configured rules did not find a critical or high-severity backend mismatch. This is not a guarantee of successful execution: runtime behavior, operator coverage, and unlisted dependencies still need verification.',
      evidence: [`${deps.length} dependencies checked`, `${findings.length} findings before this summary`],
      nextStep: 'Run a small smoke test on the target and verify any unknown findings.',
      confidence: 'medium',
      status: 'pass',
    });
  }

  // ------------------------------------------------------------- ordering
  const sorted = findings
    .map((finding, index) => ({ finding, index }))
    .sort((a, b) => {
      const severityDiff = SEVERITY_RANK[a.finding.severity] - SEVERITY_RANK[b.finding.severity];
      if (severityDiff !== 0) return severityDiff;
      return a.index - b.index;
    })
    .map(({ finding }, index) => ({ ...finding, id: `F-${String(index + 1).padStart(2, '0')}` }));

  const risks = computeRisks(sorted);
  const stats = computeStats(sorted);
  const verdictInfo = computeVerdict(sorted, risks, deps.length, signals.frameworks.length, stats.unknowns);

  const unknowns = unique([
    ...sorted
      .filter((finding) => finding.status === 'unknown')
      .map((finding) => `${finding.title} — ${finding.component}`),
    ...missing.map((field) => `${field.label} is not specified for the target.`),
    ...profile.inspection.limitations,
  ]);

  const limitations = unique([
    'Rule-based assessment only. No project code was executed, compiled, or benchmarked.',
    'Predictions are preliminary and do not guarantee successful execution.',
    target.source === 'preset'
      ? 'The target environment was selected from an example preset, not detected on real hardware.'
      : 'The target environment was entered manually and was not verified by a diagnostic agent.',
    profile.inspection.method === 'github-api'
      ? 'GitHub inspection covers manifest files and repository tree metadata only; source semantics, build scripts, and runtime behavior were not executed.'
      : profile.inspection.method === 'file-upload'
        ? `Dependencies were parsed from uploaded manifest file(s): ${profile.inspection.files.join(', ') || 'unknown file'}. Only declared dependencies were inspected.`
        : 'Dependencies were provided manually; AccelGuard did not inspect project source code.',
    ...profile.inspection.limitations,
  ]);

  return {
    id: '',
    createdAt: new Date().toISOString(),
    project: profile,
    target,
    findings: sorted,
    risks,
    verdict: verdictInfo.verdict,
    verdictReason: verdictInfo.reason,
    summary: buildSummary(profile, target, verdictInfo.verdict, sorted, risks),
    unknowns,
    limitations,
    stats,
    engineVersion: ENGINE_VERSION,
    ruleEngineVersion: RULE_ENGINE_VERSION,
  };
}

function computeRisks(findings: Finding[]): RiskScores {
  const scores: RiskScores = { dependency: 0, hardware: 0, runtime: 0, customKernel: 0, overall: 0 };
  const confidenceFactor: Record<Confidence, number> = { high: 1, medium: 0.85, low: 0.65, unknown: 0.5 };
  for (const finding of findings) {
    if (finding.status === 'pass') continue;
    // Unknown findings contribute half weight: uncertainty is risk, but not proof of failure.
    const statusFactor = finding.status === 'unknown' ? 0.5 : 1;
    const weight = WEIGHTS[finding.severity] * confidenceFactor[finding.confidence] * statusFactor;
    if (finding.category === 'framework') scores.dependency += weight;
    else if (finding.category === 'backend' || finding.category === 'portability' || finding.category === 'optimization') scores.hardware += weight;
    else if (finding.category === 'runtime' || finding.category === 'version') scores.runtime += weight;
    else if (finding.category === 'custom-kernel') scores.customKernel += weight;
  }
  scores.dependency = Math.min(100, Math.round(scores.dependency));
  scores.hardware = Math.min(100, Math.round(scores.hardware));
  scores.runtime = Math.min(100, Math.round(scores.runtime));
  scores.customKernel = Math.min(100, Math.round(scores.customKernel));
  const weighted = scores.dependency * 0.3 + scores.hardware * 0.35 + scores.runtime * 0.2 + scores.customKernel * 0.15;
  scores.overall = Math.min(100, Math.round(weighted));
  const hasCritical = findings.some((finding) => finding.severity === 'critical' && finding.status === 'issue');
  if (hasCritical) scores.overall = Math.max(scores.overall, 65);
  const hasMaterialUnknown = findings.some(
    (finding) =>
      finding.status === 'unknown' &&
      (finding.severity === 'critical' || finding.severity === 'high' || finding.severity === 'medium'),
  );
  if (hasMaterialUnknown) scores.overall = Math.max(scores.overall, 12);
  return scores;
}

function computeStats(findings: Finding[]): FindingStats {
  const stats: FindingStats = { critical: 0, high: 0, medium: 0, low: 0, info: 0, unknowns: 0, checks: findings.length };
  for (const finding of findings) {
    if (finding.severity === 'critical') stats.critical += 1;
    else if (finding.severity === 'high') stats.high += 1;
    else if (finding.severity === 'medium') stats.medium += 1;
    else if (finding.severity === 'low') stats.low += 1;
    else stats.info += 1;
    if (finding.status === 'unknown') stats.unknowns += 1;
  }
  return stats;
}

function computeVerdict(
  findings: Finding[],
  risks: RiskScores,
  dependencyCount: number,
  frameworkCount: number,
  unknownCount: number,
): { verdict: Verdict; reason: string } {
  const critical = findings.filter((finding) => finding.severity === 'critical' && finding.status === 'issue').length;
  const high = findings.filter((finding) => finding.severity === 'high' && finding.status === 'issue').length;
  const medium = findings.filter((finding) => finding.severity === 'medium' && finding.status === 'issue').length;
  const mediumPlusUnknown = findings.filter(
    (finding) =>
      finding.status === 'unknown' &&
      (finding.severity === 'critical' || finding.severity === 'high' || finding.severity === 'medium'),
  ).length;

  if (dependencyCount === 0) {
    return {
      verdict: 'insufficient-information',
      reason: 'No dependency data was available, so no compatibility conclusion can be drawn.',
    };
  }
  if (critical > 0) {
    return {
      verdict: 'high-risk',
      reason: `${critical} critical backend or kernel issue${critical === 1 ? '' : 's'} detected. The project is not expected to run unchanged on this target.`,
    };
  }
  if (risks.overall >= 60) {
    return {
      verdict: 'high-risk',
      reason: `The aggregated risk score is ${risks.overall}/100, driven by backend/runtime mismatches. Mitigations are required before attempting execution.`,
    };
  }
  if (frameworkCount === 0 && unknownCount >= 2) {
    return {
      verdict: 'insufficient-information',
      reason: 'No recognized framework was found and several environment facts are unknown. Add framework information or verify the stack manually.',
    };
  }
  if (unknownCount >= 3 && risks.overall < 15) {
    return {
      verdict: 'insufficient-information',
      reason: 'Most checks could not be completed because key environment or dependency details are unknown.',
    };
  }
  if (high > 0 || medium > 0 || mediumPlusUnknown > 0 || risks.overall >= 15) {
    return {
      verdict: 'compatible-with-changes',
      reason: 'No critical blocker was detected, but one or more issues or unknowns require changes or verification before execution.',
    };
  }
  return {
    verdict: 'likely-compatible',
    reason: 'No high- or critical-severity issue was detected by the current rules. Runtime verification is still required.',
  };
}

function buildSummary(
  profile: ProjectProfile,
  target: TargetEnvironment,
  verdict: Verdict,
  findings: Finding[],
  risks: RiskScores,
): string {
  const critical = findings.filter((finding) => finding.severity === 'critical').length;
  const high = findings.filter((finding) => finding.severity === 'high').length;
  const targetName = target.name || `${VENDOR_NAME[target.vendor]} environment`;
  const deps = profile.dependencies.length;
  const frameworkText = profile.signals.frameworks.length > 0 ? profile.signals.frameworks.join(', ') : 'no recognized framework';

  if (verdict === 'insufficient-information') {
    return `AccelGuard could not make a reliable compatibility assessment for ${targetName}. ${deps} dependencies were parsed (${frameworkText}), but key evidence is missing. Treat the result as unknown and complete the environment or dependency profile.`;
  }
  if (verdict === 'high-risk') {
    return `AccelGuard predicts high execution risk for ${targetName}. ${critical} critical and ${high} high-severity findings were detected across ${deps} dependencies (${frameworkText}); risk score ${risks.overall}/100. The project should not be expected to run unchanged without targeted mitigation and verification.`;
  }
  if (verdict === 'compatible-with-changes') {
    return `AccelGuard found a plausible path to run this project on ${targetName}, but changes or verification are required. ${high} high and ${critical} critical issues were detected; risk score ${risks.overall}/100. Review the mitigation plan before execution.`;
  }
  return `AccelGuard did not detect a blocking compatibility issue for ${targetName} in ${deps} declared dependencies (${frameworkText}). Risk score ${risks.overall}/100. This is a preliminary rule-based result; run a smoke test on the target before relying on it.`;
}

export { VENDOR_NAME };

import { missingEnvFields } from './environment';
import { cudaTagVersion, cudaVersionsCompatible, parseVersion, pythonCompatibility, rocmTagVersion, rocmVersionsCompatible } from './versions';
import type { DiagnosticsCheck, DiagnosticsResult, TargetEnvironment } from './types';

const push = (
  checks: DiagnosticsCheck[],
  id: string,
  label: string,
  status: DiagnosticsCheck['status'],
  detail: string,
  hint?: string,
) => checks.push({ id, label, status, detail, hint });

/**
 * Browser-side consistency check for manually entered environment data.
 * This does NOT detect hardware; it only checks the configuration for
 * missing fields and internal inconsistencies.
 */
export function runEnvironmentDiagnostics(env: TargetEnvironment): DiagnosticsResult {
  const checks: DiagnosticsCheck[] = [];
  const missing = missingEnvFields(env);
  const missingKeys = new Set(missing.map((field) => String(field.key)));

  const runtimeKey = env.vendor === 'nvidia' ? 'cudaVersion' : env.vendor === 'amd' ? 'rocmVersion' : env.vendor === 'intel' ? 'xpuVersion' : null;
  const runtimeLabel = env.vendor === 'nvidia' ? 'CUDA version' : env.vendor === 'amd' ? 'ROCm version' : env.vendor === 'intel' ? 'Intel XPU version' : 'CPU execution';

  if (env.vendor === 'cpu') {
    push(checks, 'execution-device', 'Execution device', 'pass', 'Target is configured for CPU execution.');
  } else if (runtimeKey && !missingKeys.has(runtimeKey)) {
    push(checks, 'vendor-runtime', runtimeLabel, 'pass', `${runtimeLabel} is specified as ${String(env[runtimeKey as keyof TargetEnvironment])}.`);
  } else {
    push(checks, 'vendor-runtime', runtimeLabel, 'fail', `${runtimeLabel} is missing for the selected ${env.vendor.toUpperCase()} target.`, 'Add the runtime version from the target host.');
  }

  if (missingKeys.has('gpuModel')) {
    push(checks, 'gpu-model', 'GPU model', 'fail', 'No GPU model is configured.', 'Record the exact device model for traceability.');
  } else {
    push(checks, 'gpu-model', 'GPU model', 'pass', `GPU model: ${env.gpuModel}.`);
  }

  if (missingKeys.has('driverVersion')) {
    push(checks, 'driver', 'GPU driver version', 'fail', 'No GPU driver version is configured.', 'Run nvidia-smi, rocminfo, or xpu-smi on the target.');
  } else {
    push(checks, 'driver', 'GPU driver version', 'pass', `Driver: ${env.driverVersion}.`);
  }

  if (missingKeys.has('pythonVersion')) {
    push(checks, 'python', 'Python version', 'fail', 'No Python version is configured.');
  } else {
    push(checks, 'python', 'Python version', 'pass', `Python ${env.pythonVersion}.`);
  }

  if (missingKeys.has('torchVersion')) {
    push(checks, 'torch', 'PyTorch version', 'fail', 'No PyTorch version is configured.', 'This is required to evaluate PyTorch-based projects.');
  } else {
    push(checks, 'torch', 'PyTorch version', 'pass', `PyTorch ${env.torchVersion}.`);
  }

  const pyCheck = pythonCompatibility(env.pythonVersion, env.torchVersion);
  if (pyCheck.status === 'ok') {
    push(checks, 'python-torch', 'Python / PyTorch wheel window', 'pass', pyCheck.detail);
  } else if (pyCheck.status === 'mismatch') {
    push(checks, 'python-torch', 'Python / PyTorch wheel window', 'fail', pyCheck.detail, 'Select a supported Python version or a different PyTorch release.');
  } else {
    push(checks, 'python-torch', 'Python / PyTorch wheel window', 'unknown', pyCheck.detail);
  }

  if (env.vendor === 'nvidia') {
    const tag = cudaTagVersion(env.torchVersion);
    if (!env.cudaVersion) {
      push(checks, 'cuda-alignment', 'CUDA build alignment', 'fail', 'CUDA version is missing, so PyTorch wheel alignment cannot be checked.');
    } else if (!tag) {
      push(checks, 'cuda-alignment', 'CUDA build alignment', 'unknown', 'The configured PyTorch version does not include a CUDA local build tag (for example +cu124), so alignment cannot be checked from the version string.');
    } else {
      const comparison = cudaVersionsCompatible(tag, env.cudaVersion);
      push(
        checks,
        'cuda-alignment',
        'CUDA build alignment',
        comparison === 'match' ? 'pass' : comparison === 'major-mismatch' ? 'fail' : 'warn',
        comparison === 'match'
          ? `PyTorch build tag cu${tag.major}${tag.minor} matches CUDA ${env.cudaVersion}.`
          : `PyTorch build tag cu${tag.major}${tag.minor} differs from CUDA ${env.cudaVersion}.`,
        comparison === 'match' ? undefined : 'Verify driver compatibility and install the matching wheel.',
      );
    }
  }

  if (env.vendor === 'amd') {
    const tag = rocmTagVersion(env.torchVersion);
    if (!env.rocmVersion) {
      push(checks, 'rocm-alignment', 'ROCm build alignment', 'fail', 'ROCm version is missing, so PyTorch wheel alignment cannot be checked.');
    } else if (!tag) {
      push(checks, 'rocm-alignment', 'ROCm build alignment', 'unknown', 'The configured PyTorch version does not include a ROCm build tag, so alignment cannot be checked from the version string.');
    } else {
      const comparison = rocmVersionsCompatible(tag, env.rocmVersion);
      push(
        checks,
        'rocm-alignment',
        'ROCm build alignment',
        comparison === 'match' ? 'pass' : comparison === 'major-mismatch' ? 'fail' : 'warn',
        comparison === 'match'
          ? `PyTorch ROCm build matches ROCm ${env.rocmVersion}.`
          : `PyTorch ROCm build (${tag.major}.${tag.minor}) differs from target ROCm ${env.rocmVersion}.`,
      );
    }
  }

  if (env.vendor === 'intel') {
    const oneApiMissing = missingKeys.has('oneApiVersion');
    push(
      checks,
      'oneapi',
      'oneAPI toolkit version',
      oneApiMissing ? 'warn' : 'pass',
      oneApiMissing ? 'oneAPI version is not configured.' : `oneAPI ${env.oneApiVersion}.`,
      oneApiMissing ? 'Intel XPU stacks usually require a compatible oneAPI runtime.' : undefined,
    );
  }

  if (env.vendor === 'cpu') {
    const gpuRuntime = [env.cudaVersion, env.rocmVersion, env.xpuVersion].filter(Boolean);
    if (gpuRuntime.length > 0) {
      push(checks, 'cpu-fields', 'CPU-only consistency', 'warn', `CPU-only target still has GPU runtime fields: ${gpuRuntime.join(', ')}.`, 'Clear GPU-specific fields to avoid confusion.');
    } else {
      push(checks, 'cpu-fields', 'CPU-only consistency', 'pass', 'No GPU runtime fields are configured.');
    }
    const torchBuild = env.torchVersion?.toLowerCase() ?? '';
    if (/\+(cu|rocm|xpu)/.test(torchBuild)) {
      push(checks, 'cpu-torch-build', 'PyTorch build type', 'warn', 'The configured PyTorch version appears to be a GPU build on a CPU-only target.');
    } else if (torchBuild) {
      push(checks, 'cpu-torch-build', 'PyTorch build type', 'pass', 'No GPU build tag detected on the configured PyTorch version.');
    }
  }

  if (missingKeys.has('os')) {
    push(checks, 'os', 'Operating system', 'warn', 'Operating system is not specified.');
  } else {
    push(checks, 'os', 'Operating system', 'pass', `OS: ${env.os}.`);
  }

  if (!env.name.trim()) {
    push(checks, 'name', 'Environment label', 'warn', 'The environment has no descriptive label.');
  } else {
    push(checks, 'name', 'Environment label', 'pass', `Label: ${env.name}.`);
  }

  if (env.source === 'preset') {
    push(
      checks,
      'preset-source',
      'Configuration source',
      'warn',
      'This environment came from an example preset. It is not a verified hardware detection.',
      'Run the future local diagnostic agent or confirm values manually on the host.',
    );
  } else {
    push(checks, 'preset-source', 'Configuration source', 'pass', 'Values were entered manually and have not been verified by a diagnostic agent.');
  }

  const applicable = checks.filter((check) => check.status !== 'unknown');
  const points = applicable.reduce((sum, check) => sum + (check.status === 'pass' ? 1 : check.status === 'warn' ? 0.5 : 0), 0);
  const score = applicable.length > 0 ? Math.round((points / applicable.length) * 100) : 0;
  const fails = checks.filter((check) => check.status === 'fail').length;
  const warns = checks.filter((check) => check.status === 'warn').length;
  const unknown = checks.filter((check) => check.status === 'unknown').length;

  const summary =
    fails > 0
      ? `${fails} required field${fails === 1 ? ' is' : 's are'} missing or inconsistent. Complete the environment before relying on analysis results.`
      : warns > 0
        ? `Configuration is internally consistent, with ${warns} warning${warns === 1 ? '' : 's'} and ${unknown} unknown check${unknown === 1 ? '' : 's'}. Values are still user-provided, not detected.`
        : 'All configured fields passed the internal consistency checks. This does not verify the actual hardware.';

  return { checks, score, summary, missingFields: missing.map((field) => String(field.key)) };
}

export function diagnosticsLabel(status: DiagnosticsCheck['status']): string {
  switch (status) {
    case 'pass':
      return 'Pass';
    case 'warn':
      return 'Warning';
    case 'fail':
      return 'Missing';
    default:
      return 'Unknown';
  }
}

export function envVersionHint(value?: string): string {
  const parsed = parseVersion(value);
  return parsed ? parsed.raw : 'not specified';
}

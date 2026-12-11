import type { TargetEnvironment } from './types';

export interface EnvField {
  key: keyof TargetEnvironment;
  label: string;
}

export function requiredEnvFields(env: TargetEnvironment): EnvField[] {
  const common: EnvField[] = [
    { key: 'os', label: 'Operating system' },
    { key: 'pythonVersion', label: 'Python version' },
    { key: 'torchVersion', label: 'PyTorch version' },
  ];
  if (env.vendor === 'cpu') {
    return [...common, { key: 'gpuModel', label: 'Execution device' }];
  }
  const vendorFields: EnvField[] =
    env.vendor === 'nvidia'
      ? [{ key: 'cudaVersion', label: 'CUDA version' }]
      : env.vendor === 'amd'
        ? [{ key: 'rocmVersion', label: 'ROCm version' }]
        : [
            { key: 'xpuVersion', label: 'Intel XPU version' },
            { key: 'oneApiVersion', label: 'oneAPI version' },
          ];
  return [
    { key: 'gpuModel', label: 'GPU model' },
    { key: 'driverVersion', label: 'GPU driver version' },
    ...vendorFields,
    ...common,
  ];
}

export function missingEnvFields(env: TargetEnvironment): EnvField[] {
  return requiredEnvFields(env).filter((field) => {
    const value = env[field.key];
    return typeof value !== 'string' || value.trim().length === 0;
  });
}

export function environmentCompleteness(env: TargetEnvironment): number {
  const required = requiredEnvFields(env);
  if (required.length === 0) return 0;
  const present = required.filter((field) => {
    const value = env[field.key];
    return typeof value === 'string' && value.trim().length > 0;
  }).length;
  return Math.round((present / required.length) * 100);
}

export function environmentSummary(env: TargetEnvironment): string {
  const bits = [env.gpuModel, env.os].filter(Boolean);
  if (env.vendor === 'nvidia' && env.cudaVersion) bits.push(`CUDA ${env.cudaVersion}`);
  if (env.vendor === 'amd' && env.rocmVersion) bits.push(`ROCm ${env.rocmVersion}`);
  if (env.vendor === 'intel') {
    if (env.xpuVersion) bits.push(`XPU ${env.xpuVersion}`);
    if (env.oneApiVersion) bits.push(`oneAPI ${env.oneApiVersion}`);
  }
  if (env.vendor === 'cpu') bits.push('CPU execution');
  return bits.length > 0 ? bits.join(' · ') : 'Environment details incomplete';
}

import type { TargetEnvironment, Vendor } from './types';

export interface EnvironmentPreset {
  id: string;
  label: string;
  vendor: Vendor;
  description: string;
  environment: TargetEnvironment;
}

/**
 * Example configurations only. These are NOT hardware detections and are
 * labelled as such throughout the UI.
 */
export const ENVIRONMENT_PRESETS: EnvironmentPreset[] = [
  {
    id: 'nvidia-a100-cu121',
    label: 'NVIDIA A100 80GB',
    vendor: 'nvidia',
    description: 'Data-center Ampere · CUDA 12.1',
    environment: {
      name: 'NVIDIA A100 · CUDA 12.1',
      vendor: 'nvidia',
      gpuModel: 'NVIDIA A100 80GB',
      os: 'Ubuntu 22.04 LTS',
      driverVersion: '535.104.05',
      pythonVersion: '3.10',
      torchVersion: '2.3.1',
      cudaVersion: '12.1',
      source: 'preset',
      presetId: 'nvidia-a100-cu121',
    },
  },
  {
    id: 'nvidia-4090-cu124',
    label: 'NVIDIA RTX 4090',
    vendor: 'nvidia',
    description: 'Workstation Ada · CUDA 12.4',
    environment: {
      name: 'NVIDIA RTX 4090 · CUDA 12.4',
      vendor: 'nvidia',
      gpuModel: 'NVIDIA GeForce RTX 4090 24GB',
      os: 'Ubuntu 22.04 LTS',
      driverVersion: '550.54.14',
      pythonVersion: '3.11',
      torchVersion: '2.4.1',
      cudaVersion: '12.4',
      source: 'preset',
      presetId: 'nvidia-4090-cu124',
    },
  },
  {
    id: 'nvidia-l4-cu118',
    label: 'NVIDIA L4',
    vendor: 'nvidia',
    description: 'Inference Ada · legacy CUDA 11.8',
    environment: {
      name: 'NVIDIA L4 · CUDA 11.8',
      vendor: 'nvidia',
      gpuModel: 'NVIDIA L4 24GB',
      os: 'Ubuntu 20.04 LTS',
      driverVersion: '525.105.17',
      pythonVersion: '3.10',
      torchVersion: '2.1.2',
      cudaVersion: '11.8',
      source: 'preset',
      presetId: 'nvidia-l4-cu118',
    },
  },
  {
    id: 'amd-mi300x-rocm61',
    label: 'AMD Instinct MI300X',
    vendor: 'amd',
    description: 'Data-center CDNA3 · ROCm 6.1',
    environment: {
      name: 'AMD MI300X · ROCm 6.1',
      vendor: 'amd',
      gpuModel: 'AMD Instinct MI300X 192GB',
      os: 'Ubuntu 22.04 LTS',
      driverVersion: 'amdgpu 6.8.5',
      pythonVersion: '3.10',
      torchVersion: '2.4.1',
      rocmVersion: '6.1.2',
      source: 'preset',
      presetId: 'amd-mi300x-rocm61',
    },
  },
  {
    id: 'amd-7900xtx-rocm60',
    label: 'AMD Radeon RX 7900 XTX',
    vendor: 'amd',
    description: 'Consumer RDNA3 · ROCm 6.0',
    environment: {
      name: 'AMD RX 7900 XTX · ROCm 6.0',
      vendor: 'amd',
      gpuModel: 'AMD Radeon RX 7900 XTX 24GB',
      os: 'Ubuntu 22.04 LTS',
      driverVersion: 'amdgpu 6.7.0',
      pythonVersion: '3.10',
      torchVersion: '2.2.2',
      rocmVersion: '6.0.2',
      source: 'preset',
      presetId: 'amd-7900xtx-rocm60',
    },
  },
  {
    id: 'intel-max1550-xpu',
    label: 'Intel Data Center GPU Max 1550',
    vendor: 'intel',
    description: 'Data-center Xe · XPU / oneAPI',
    environment: {
      name: 'Intel Max 1550 · XPU 2025.0',
      vendor: 'intel',
      gpuModel: 'Intel Data Center GPU Max 1550 128GB',
      os: 'Ubuntu 22.04 LTS',
      driverVersion: '1.6.0',
      pythonVersion: '3.11',
      torchVersion: '2.5.1+xpu',
      xpuVersion: '2025.0.1',
      oneApiVersion: '2025.0',
      source: 'preset',
      presetId: 'intel-max1550-xpu',
    },
  },
  {
    id: 'intel-arc-a770-xpu',
    label: 'Intel Arc A770',
    vendor: 'intel',
    description: 'Workstation Arc · XPU on Windows',
    environment: {
      name: 'Intel Arc A770 · XPU',
      vendor: 'intel',
      gpuModel: 'Intel Arc A770 16GB',
      os: 'Windows 11 23H2',
      driverVersion: '32.0.101.6078',
      pythonVersion: '3.11',
      torchVersion: '2.5.1+xpu',
      xpuVersion: '2025.0.1',
      oneApiVersion: '2025.0',
      source: 'preset',
      presetId: 'intel-arc-a770-xpu',
    },
  },
  {
    id: 'cpu-linux-x86',
    label: 'CPU-only x86_64',
    vendor: 'cpu',
    description: 'Linux host · no GPU runtime',
    environment: {
      name: 'CPU-only · x86_64 Linux',
      vendor: 'cpu',
      gpuModel: 'None (CPU execution)',
      os: 'Ubuntu 22.04 LTS',
      pythonVersion: '3.11',
      torchVersion: '2.4.1+cpu',
      source: 'preset',
      presetId: 'cpu-linux-x86',
    },
  },
];

export const VENDOR_LABELS: Record<Vendor, string> = {
  nvidia: 'NVIDIA',
  amd: 'AMD',
  intel: 'Intel',
  cpu: 'CPU-only',
};

export const emptyEnvironment = (): TargetEnvironment => ({
  name: '',
  vendor: 'nvidia',
  source: 'manual',
});

export function getPreset(id?: string): EnvironmentPreset | undefined {
  return ENVIRONMENT_PRESETS.find((preset) => preset.id === id);
}

export function cloneEnvironment(env: TargetEnvironment): TargetEnvironment {
  return { ...env };
}

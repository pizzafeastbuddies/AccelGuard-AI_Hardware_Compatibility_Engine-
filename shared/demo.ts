import { getPreset } from './presets';
import type { Dependency, ProjectDraft, TargetEnvironment } from './types';

const dep = (name: string, spec = '', group: Dependency['group'] = 'core', source = 'requirements.txt'): Dependency => ({
  name,
  spec,
  raw: `${name}${spec}`,
  group,
  source,
});

/**
 * The demonstration scenario: a hypothetical PyTorch CUDA research project
 * evaluated against an Intel XPU environment. Inputs are constructed.
 */
export function demoProjectDraft(): ProjectDraft {
  return {
    name: 'SparseAttention Research Kit',
    description:
      'Hypothetical PyTorch research project implementing sparse attention kernels, developed and benchmarked on NVIDIA CUDA. Constructed to demonstrate the Intel XPU compatibility workflow.',
    source: 'requirements',
    dependencies: [
      dep('torch', '==2.3.1+cu121'),
      dep('torchvision', '==0.18.1+cu121'),
      dep('flash-attn', '==2.6.3'),
      dep('triton', '==2.3.0'),
      dep('xformers', '==0.0.27.post2', 'optional', 'requirements-optional.txt'),
      dep('transformers', '==4.44.2'),
      dep('accelerate', '==0.34.2'),
      dep('numpy', '==1.26.4'),
      dep('einops', '==0.8.0'),
      dep('wandb', '==0.17.9'),
    ],
    config: {
      usesCustomCudaExtension: true,
      requiresGpu: true,
      usesDistributed: false,
      notes: 'Demonstration project. Original environment: 8× NVIDIA A100, CUDA 12.1, PyTorch 2.3.1.',
    },
    inspection: {
      method: 'file-upload',
      inspectedAt: new Date().toISOString(),
      files: ['requirements.txt', 'requirements-optional.txt'],
      limitations: ['Demonstration scenario: manifest contents were constructed for this example.'],
    },
  };
}

export function demoTarget(): TargetEnvironment {
  const preset = getPreset('intel-max1550-xpu');
  if (!preset) throw new Error('Demo preset is missing');
  return { ...preset.environment };
}

export const DEMO_NOTE =
  'Demonstration scenario: this project is hypothetical and the result was generated from constructed inputs. It is not a verified test result.';

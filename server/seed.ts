import { randomUUID } from 'node:crypto';
import { analyzeProject } from '../shared/rules';
import { profileProject } from '../shared/catalog';
import { getPreset } from '../shared/presets';
import { DEMO_NOTE, demoProjectDraft, demoTarget } from '../shared/demo';
import type { Analysis, Dependency, ProjectDraft, TargetEnvironment } from '../shared/types';

const dep = (name: string, spec = '', group: Dependency['group'] = 'core', source = 'requirements.txt'): Dependency => ({
  name,
  spec,
  raw: `${name}${spec}`,
  group,
  source,
});

function presetTarget(id: string): TargetEnvironment {
  const preset = getPreset(id);
  if (!preset) throw new Error(`Unknown preset ${id}`);
  return { ...preset.environment };
}

function makeDemo(
  draft: ProjectDraft,
  target: TargetEnvironment,
  hoursAgo: number,
  demoNote: string,
): Analysis {
  const profile = profileProject(draft);
  const analysis = analyzeProject(profile, target);
  analysis.id = randomUUID();
  analysis.createdAt = new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString();
  analysis.isDemo = true;
  analysis.project.inspection.inspectedAt = analysis.createdAt;
  analysis.limitations.unshift(demoNote);
  return analysis;
}

/**
 * Constructed demonstration data. Every analysis is produced by the real
 * rule engine from the inputs below, so the findings are reproducible.
 */
export function seedDemoAnalyses(): Analysis[] {
  const analyses: Analysis[] = [];

  analyses.push(makeDemo(demoProjectDraft(), demoTarget(), 3, DEMO_NOTE));

  analyses.push(
    makeDemo(
      {
        name: 'Vision Transformer Serving',
        description:
          'TensorFlow and ONNX Runtime inference service originally deployed on NVIDIA CUDA, evaluated against an AMD MI300X ROCm host.',
        source: 'requirements',
        dependencies: [
          dep('tensorflow', '==2.15.1'),
          dep('onnxruntime-gpu', '==1.18.1'),
          dep('numpy', '==1.26.4'),
          dep('pillow', '==10.4.0'),
          dep('opencv-python-headless', '==4.10.0.84'),
          dep('fastapi', '==0.115.0'),
          dep('uvicorn', '==0.30.6'),
        ],
        config: { requiresGpu: true, notes: 'Serving workload; batch size 16.' },
        inspection: {
          method: 'file-upload',
          inspectedAt: new Date().toISOString(),
          files: ['requirements.txt'],
          limitations: ['Demonstration scenario: manifest contents were constructed for this example.'],
        },
      },
      presetTarget('amd-mi300x-rocm61'),
      27,
      'Demonstration scenario: constructed inputs, not a verified test result.',
    ),
  );

  analyses.push(
    makeDemo(
      {
        name: 'LLM Inference Microservice',
        description:
          'vLLM-based inference service with a pinned CUDA 12.4 PyTorch build, targeting an NVIDIA A100 host that reports CUDA 12.1.',
        source: 'requirements',
        dependencies: [
          dep('torch', '==2.4.0+cu124'),
          dep('vllm', '==0.6.2'),
          dep('transformers', '==4.44.2'),
          dep('accelerate', '==0.34.2'),
          dep('fastapi', '==0.115.0'),
          dep('uvicorn', '==0.30.6'),
        ],
        config: { requiresGpu: true, notes: 'Single-GPU inference service.' },
        inspection: {
          method: 'file-upload',
          inspectedAt: new Date().toISOString(),
          files: ['requirements.txt'],
          limitations: ['Demonstration scenario: manifest contents were constructed for this example.'],
        },
      },
      presetTarget('nvidia-a100-cu121'),
      50,
      'Demonstration scenario: constructed inputs, not a verified test result.',
    ),
  );

  analyses.push(
    makeDemo(
      {
        name: 'Edge OCR Pipeline',
        description:
          'CPU-deployed OCR pipeline using ONNX Runtime and OpenVINO for document pre-processing and text recognition.',
        source: 'requirements',
        dependencies: [
          dep('onnxruntime', '==1.18.1'),
          dep('openvino', '==2024.4.0'),
          dep('numpy', '==1.26.4'),
          dep('opencv-python-headless', '==4.10.0.84'),
          dep('pillow', '==10.4.0'),
        ],
        config: { requiresGpu: false, notes: 'CPU deployment; throughput target 20 pages/s.' },
        inspection: {
          method: 'file-upload',
          inspectedAt: new Date().toISOString(),
          files: ['requirements.txt'],
          limitations: ['Demonstration scenario: manifest contents were constructed for this example.'],
        },
      },
      presetTarget('cpu-linux-x86'),
      96,
      'Demonstration scenario: constructed inputs, not a verified test result.',
    ),
  );

  analyses.push(
    makeDemo(
      {
        name: 'JAX Diffusion Experiment',
        description:
          'JAX/Flax diffusion experiment installed with CUDA extras, evaluated against an AMD MI300X ROCm target.',
        source: 'requirements',
        dependencies: [
          dep('jax', '[cuda12]==0.4.30'),
          dep('jaxlib', '==0.4.30'),
          dep('flax', '==0.8.5'),
          dep('optax', '==0.2.3'),
          dep('numpy', '==1.26.4'),
        ],
        config: { requiresGpu: true },
        inspection: {
          method: 'file-upload',
          inspectedAt: new Date().toISOString(),
          files: ['requirements.txt'],
          limitations: ['Demonstration scenario: manifest contents were constructed for this example.'],
        },
      },
      presetTarget('amd-mi300x-rocm61'),
      150,
      'Demonstration scenario: constructed inputs, not a verified test result.',
    ),
  );

  analyses.push(
    makeDemo(
      {
        name: 'Unprofiled Notebook Sandbox',
        description:
          'Placeholder for a notebook project whose dependencies and target environment have not been collected yet. Shows how AccelGuard reports insufficient information.',
        source: 'manual',
        dependencies: [],
        config: {},
        inspection: {
          method: 'manual',
          inspectedAt: new Date().toISOString(),
          files: [],
          limitations: ['No dependency data was provided for this demonstration record.'],
        },
      },
      {
        name: 'Unverified local workstation',
        vendor: 'nvidia',
        source: 'manual',
      },
      220,
      'Demonstration scenario: constructed inputs, not a verified test result.',
    ),
  );

  return analyses;
}

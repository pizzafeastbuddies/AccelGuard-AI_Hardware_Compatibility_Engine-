import type {
  Dependency,
  DetectedItem,
  ProjectConfig,
  ProjectDraft,
  ProjectProfile,
  ProjectSignals,
} from './types';

export const normalizeKey = (name: string): string =>
  name
    .toLowerCase()
    .split('[')[0]
    .replace(/[_\s]+/g, '-')
    .replace(/^-+|-+$/g, '');

type CatalogEntry = {
  key: string;
  label: string;
  kind: DetectedItem['kind'];
  vendor: DetectedItem['vendor'];
  /** Framework identifier used for compatibility rules. */
  framework?: string;
};

/**
 * Small, explicit catalog of packages AccelGuard understands.
 * Anything outside the catalog is still listed, but not interpreted.
 */
const CATALOG: CatalogEntry[] = [
  // Frameworks
  { key: 'torch', label: 'PyTorch', kind: 'framework', vendor: 'any', framework: 'pytorch' },
  { key: 'pytorch', label: 'PyTorch', kind: 'framework', vendor: 'any', framework: 'pytorch' },
  { key: 'torchvision', label: 'TorchVision', kind: 'library', vendor: 'any', framework: 'pytorch' },
  { key: 'torchaudio', label: 'TorchAudio', kind: 'library', vendor: 'any', framework: 'pytorch' },
  { key: 'pytorch-lightning', label: 'PyTorch Lightning', kind: 'library', vendor: 'any', framework: 'pytorch' },
  { key: 'lightning', label: 'Lightning', kind: 'library', vendor: 'any', framework: 'pytorch' },
  { key: 'tensorflow', label: 'TensorFlow', kind: 'framework', vendor: 'any', framework: 'tensorflow' },
  { key: 'tensorflow-gpu', label: 'TensorFlow (GPU package)', kind: 'framework', vendor: 'cuda', framework: 'tensorflow' },
  { key: 'tf-nightly', label: 'TensorFlow Nightly', kind: 'framework', vendor: 'any', framework: 'tensorflow' },
  { key: 'keras', label: 'Keras', kind: 'library', vendor: 'any', framework: 'tensorflow' },
  { key: 'jax', label: 'JAX', kind: 'framework', vendor: 'any', framework: 'jax' },
  { key: 'jaxlib', label: 'JAXLib', kind: 'library', vendor: 'any', framework: 'jax' },
  { key: 'onnxruntime', label: 'ONNX Runtime', kind: 'framework', vendor: 'any', framework: 'onnxruntime' },
  { key: 'onnxruntime-gpu', label: 'ONNX Runtime GPU', kind: 'framework', vendor: 'cuda', framework: 'onnxruntime' },
  { key: 'onnxruntime-openvino', label: 'ONNX Runtime OpenVINO', kind: 'framework', vendor: 'xpu', framework: 'onnxruntime' },
  { key: 'onnxruntime-directml', label: 'ONNX Runtime DirectML', kind: 'framework', vendor: 'any', framework: 'onnxruntime' },
  { key: 'openvino', label: 'OpenVINO', kind: 'framework', vendor: 'xpu', framework: 'openvino' },
  { key: 'openvino-dev', label: 'OpenVINO Dev Tools', kind: 'tooling', vendor: 'xpu', framework: 'openvino' },
  { key: 'paddlepaddle', label: 'PaddlePaddle', kind: 'framework', vendor: 'any', framework: 'paddle' },
  { key: 'paddlepaddle-gpu', label: 'PaddlePaddle GPU', kind: 'framework', vendor: 'cuda', framework: 'paddle' },
  { key: 'mxnet', label: 'Apache MXNet', kind: 'framework', vendor: 'any', framework: 'mxnet' },

  // Vendor runtimes / extensions
  { key: 'triton', label: 'Triton', kind: 'runtime', vendor: 'cuda' },
  { key: 'pytorch-triton', label: 'PyTorch Triton', kind: 'runtime', vendor: 'cuda' },
  { key: 'pytorch-triton-rocm', label: 'PyTorch Triton (ROCm)', kind: 'runtime', vendor: 'rocm' },
  { key: 'intel-extension-for-pytorch', label: 'Intel Extension for PyTorch', kind: 'runtime', vendor: 'xpu' },
  { key: 'intel-extension-for-tensorflow', label: 'Intel Extension for TensorFlow', kind: 'runtime', vendor: 'xpu' },
  { key: 'ipex', label: 'Intel Extension for PyTorch', kind: 'runtime', vendor: 'xpu' },
  { key: 'dpctl', label: 'DPC++ Control (SYCL)', kind: 'runtime', vendor: 'sycl' },
  { key: 'dpcpp-cpp-rt', label: 'DPC++ Runtime (SYCL)', kind: 'runtime', vendor: 'sycl' },
  { key: 'sycl', label: 'SYCL', kind: 'runtime', vendor: 'sycl' },
  { key: 'cupy', label: 'CuPy', kind: 'library', vendor: 'cuda' },
  { key: 'pycuda', label: 'PyCUDA', kind: 'library', vendor: 'cuda' },
  { key: 'cuda-python', label: 'CUDA Python', kind: 'library', vendor: 'cuda' },
  { key: 'cudatoolkit', label: 'CUDA Toolkit', kind: 'runtime', vendor: 'cuda' },
  { key: 'cudnn', label: 'cuDNN', kind: 'runtime', vendor: 'cuda' },
  { key: 'tensorrt', label: 'TensorRT', kind: 'runtime', vendor: 'cuda' },
  { key: 'nvidia-cublas-cu12', label: 'NVIDIA CUDA libraries', kind: 'runtime', vendor: 'cuda' },
  { key: 'flash-attn', label: 'FlashAttention', kind: 'extension', vendor: 'cuda' },
  { key: 'flash-attention', label: 'FlashAttention', kind: 'extension', vendor: 'cuda' },
  { key: 'xformers', label: 'xFormers', kind: 'extension', vendor: 'cuda' },
  { key: 'apex', label: 'NVIDIA Apex', kind: 'extension', vendor: 'cuda' },
  { key: 'bitsandbytes', label: 'bitsandbytes', kind: 'library', vendor: 'cuda' },
  { key: 'deepspeed', label: 'DeepSpeed', kind: 'library', vendor: 'cuda' },
  { key: 'vllm', label: 'vLLM', kind: 'library', vendor: 'cuda' },
  { key: 'mmcv-full', label: 'MMCV (compiled ops)', kind: 'extension', vendor: 'cuda' },
  { key: 'mmcv', label: 'MMCV', kind: 'library', vendor: 'any' },
  { key: 'detectron2', label: 'Detectron2 (compiled ops)', kind: 'extension', vendor: 'cuda' },
  { key: 'hip-python', label: 'HIP Python', kind: 'library', vendor: 'rocm' },
  { key: 'amdsmi', label: 'AMD SMI', kind: 'tooling', vendor: 'rocm' },
  { key: 'rocm-smi', label: 'ROCm SMI', kind: 'tooling', vendor: 'rocm' },

  // Common AI/ML libraries (recognized, no vendor assumption)
  { key: 'transformers', label: 'Hugging Face Transformers', kind: 'library', vendor: 'any' },
  { key: 'diffusers', label: 'Diffusers', kind: 'library', vendor: 'any' },
  { key: 'accelerate', label: 'Accelerate', kind: 'library', vendor: 'any' },
  { key: 'datasets', label: 'Datasets', kind: 'library', vendor: 'any' },
  { key: 'tokenizers', label: 'Tokenizers', kind: 'library', vendor: 'any' },
  { key: 'safetensors', label: 'Safetensors', kind: 'library', vendor: 'any' },
  { key: 'numpy', label: 'NumPy', kind: 'library', vendor: 'any' },
  { key: 'scipy', label: 'SciPy', kind: 'library', vendor: 'any' },
  { key: 'pandas', label: 'pandas', kind: 'library', vendor: 'any' },
  { key: 'scikit-learn', label: 'scikit-learn', kind: 'library', vendor: 'any' },
  { key: 'opencv-python', label: 'OpenCV', kind: 'library', vendor: 'any' },
  { key: 'pillow', label: 'Pillow', kind: 'library', vendor: 'any' },
  { key: 'wandb', label: 'Weights & Biases', kind: 'tooling', vendor: 'any' },
  { key: 'tensorboard', label: 'TensorBoard', kind: 'tooling', vendor: 'any' },
  { key: 'gradio', label: 'Gradio', kind: 'tooling', vendor: 'any' },
  { key: 'fastapi', label: 'FastAPI', kind: 'tooling', vendor: 'any' },
  { key: 'uvicorn', label: 'Uvicorn', kind: 'tooling', vendor: 'any' },
  { key: 'timm', label: 'timm', kind: 'library', vendor: 'any' },
  { key: 'einops', label: 'einops', kind: 'library', vendor: 'any' },
  { key: 'sentencepiece', label: 'SentencePiece', kind: 'library', vendor: 'any' },
  { key: 'peft', label: 'PEFT', kind: 'library', vendor: 'any' },
  { key: 'trl', label: 'TRL', kind: 'library', vendor: 'any' },
  { key: 'langchain', label: 'LangChain', kind: 'library', vendor: 'any' },
  { key: 'torchmetrics', label: 'TorchMetrics', kind: 'library', vendor: 'any' },
  { key: 'tqdm', label: 'tqdm', kind: 'tooling', vendor: 'any' },
];

const BY_KEY = new Map<string, CatalogEntry>();
for (const entry of CATALOG) {
  if (!BY_KEY.has(entry.key)) BY_KEY.set(entry.key, entry);
}

export function lookupCatalog(name: string): CatalogEntry | undefined {
  const key = normalizeKey(name);
  if (BY_KEY.has(key)) return BY_KEY.get(key);
  // Families: nvidia-* wheels, cupy-cudaXX, torch-* helpers.
  if (key.startsWith('nvidia-')) return { key, label: 'NVIDIA CUDA wheel', kind: 'runtime', vendor: 'cuda' };
  if (key.startsWith('cupy-cuda')) return { key, label: 'CuPy (CUDA build)', kind: 'library', vendor: 'cuda' };
  if (key.startsWith('cupy-rocm')) return { key, label: 'CuPy (ROCm build)', kind: 'library', vendor: 'rocm' };
  if (key.startsWith('rocm')) return { key, label: 'ROCm package', kind: 'runtime', vendor: 'rocm' };
  return undefined;
}

export function localBuildTag(dep?: Dependency): 'cuda' | 'rocm' | 'xpu' | 'cpu' | 'unknown' {
  if (!dep) return 'unknown';
  const text = `${dep.spec} ${dep.raw}`.toLowerCase();
  if (/\+(cu\d{2,3}|cuda)/.test(text)) return 'cuda';
  if (/\+(rocm[\d.]*)/.test(text)) return 'rocm';
  if (/\+(xpu)/.test(text)) return 'xpu';
  if (/\+(cpu)/.test(text)) return 'cpu';
  if (/\[cuda/.test(text)) return 'cuda';
  if (/\[rocm/.test(text)) return 'rocm';
  return 'unknown';
}

export function detectSignals(dependencies: Dependency[], config: ProjectConfig): ProjectSignals {
  const frameworks = new Set<string>();
  const items: DetectedItem[] = [];
  const seen = new Set<string>();
  let cuda = false;
  let rocm = false;
  let xpu = false;
  let sycl = false;
  let triton = false;
  let customExtensions = Boolean(config.usesCustomCudaExtension);
  let xpuGpuRequired = false;

  for (const dep of dependencies) {
    const entry = lookupCatalog(dep.name);
    if (!entry) continue;
    const key = `${entry.key}::${dep.spec}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const build = localBuildTag(dep);
    const evidence = `${dep.name}${dep.spec ? dep.spec : ''}${dep.source ? ` (${dep.source})` : ''}`;
    items.push({ key: entry.key, label: entry.label, kind: entry.kind, vendor: entry.vendor, evidence });
    if (entry.framework) frameworks.add(entry.framework);

    if (entry.vendor === 'cuda' || build === 'cuda') cuda = true;
    if (entry.vendor === 'rocm' || build === 'rocm') rocm = true;
    if (entry.vendor === 'xpu' || build === 'xpu') xpu = true;
    if (entry.vendor === 'sycl') sycl = true;
    if (entry.key === 'triton' || entry.key === 'pytorch-triton' || entry.key === 'pytorch-triton-rocm') triton = true;
    if (entry.kind === 'extension') customExtensions = true;
    if (entry.key === 'jax' && /\[cuda/i.test(dep.raw)) cuda = true;
    if (entry.key === 'jax' && /\[rocm/i.test(dep.raw)) rocm = true;
    // Intel extensions and XPU PyTorch builds imply an accelerator requirement.
    // OpenVINO / ONNX Runtime OpenVINO can run on CPU, so they do not.
    if (['intel-extension-for-pytorch', 'ipex', 'intel-extension-for-tensorflow'].includes(entry.key)) xpuGpuRequired = true;
    if ((entry.key === 'torch' || entry.key === 'pytorch') && build === 'xpu') xpuGpuRequired = true;
  }

  if (config.usesCustomCudaExtension) {
    items.push({
      key: 'custom-cuda-extension',
      label: 'Custom CUDA extension (declared)',
      kind: 'extension',
      vendor: 'cuda',
      evidence: 'Project configuration: custom CUDA extension declared',
    });
    cuda = true;
  }

  if (config.requiresGpu) {
    // User-declared GPU requirement, no vendor implied.
  }

  return {
    frameworks: [...frameworks],
    cuda,
    rocm,
    xpu,
    sycl,
    triton,
    customExtensions,
    gpuRequired: Boolean(config.requiresGpu) || cuda || rocm || customExtensions || xpuGpuRequired,
    items,
  };
}

export function profileProject(draft: ProjectDraft): ProjectProfile {
  const dependencies = dedupeDependencies(draft.dependencies);
  const config = { ...draft.config };
  const signals = detectSignals(dependencies, config);
  const now = new Date().toISOString();
  return {
    name: draft.name.trim(),
    description: draft.description?.trim() || undefined,
    repoUrl: draft.repoUrl?.trim() || undefined,
    source: draft.source,
    dependencies,
    config,
    signals,
    inspection: {
      method: draft.inspection?.method ?? 'manual',
      inspectedAt: draft.inspection?.inspectedAt ?? now,
      files: draft.inspection?.files ?? [],
      limitations: draft.inspection?.limitations ?? [],
      repo: draft.inspection?.repo,
    },
  };
}

export function dedupeDependencies(deps: Dependency[]): Dependency[] {
  const map = new Map<string, Dependency>();
  for (const dep of deps) {
    const name = dep.name.trim();
    if (!name) continue;
    const key = normalizeKey(name);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { ...dep, name: key });
    } else if (!existing.spec && dep.spec) {
      map.set(key, { ...existing, spec: dep.spec, raw: dep.raw || existing.raw });
    }
  }
  return [...map.values()];
}

export function detectComponents(deps: Dependency[]): DetectedItem[] {
  return detectSignals(deps, {}).items;
}

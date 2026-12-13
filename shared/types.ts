/**
 * AccelGuard shared domain model.
 * Used by both the server (rule engine) and the browser (forms / rendering).
 */

export const ENGINE_VERSION = '0.1.0';
export const RULE_ENGINE_VERSION = 'rules-1.0';

export const VENDORS = ['nvidia', 'amd', 'intel', 'cpu'] as const;
export type Vendor = (typeof VENDORS)[number];

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const CONFIDENCES = ['high', 'medium', 'low', 'unknown'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export const VERDICTS = [
  'likely-compatible',
  'compatible-with-changes',
  'high-risk',
  'insufficient-information',
] as const;
export type Verdict = (typeof VERDICTS)[number];

export const FINDING_CATEGORIES = [
  'backend',
  'framework',
  'runtime',
  'custom-kernel',
  'version',
  'portability',
  'optimization',
  'verification',
] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

export type FindingStatus = 'issue' | 'unknown' | 'pass';
export type DependencyGroup = 'core' | 'optional' | 'dev' | 'unknown';
export type InputSource = 'github' | 'manual' | 'requirements' | 'pyproject';
export type InspectionMethod = 'manual' | 'file-upload' | 'github-api';
/** Counts Unicode code points, matching Python's len(str), not UTF-16 code units. */
export function countUnicodeCodePoints(value: string): number {
  let count = 0;
  for (let index = 0; index < value.length; count += 1) {
    const codePoint = value.codePointAt(index);
    index += codePoint !== undefined && codePoint > 0xffff ? 2 : 1;
  }
  return count;
}

const UNICODE_WHITESPACE_ONLY = /^[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]*$/u;

/** Uses the Unicode White_Space property and preserves whitespace in nonblank paths. */
export function isUnicodeWhitespaceOnly(value: string): boolean {
  return UNICODE_WHITESPACE_ONLY.test(value);
}

export const PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS = 100_000;
export const PYTHON_SOURCE_FILE_MAX_CODE_POINTS = 1_000;
export type PythonManifestType = 'requirements.txt' | 'environment.yml' | 'pyproject.toml';
export type GithubManifestPreviewStatus =
  | 'available'
  | 'empty'
  | 'too_large'
  | 'source_path_too_long'
  | 'unsupported';

export interface Dependency {
  /** Normalized display name, e.g. "flash-attn". */
  name: string;
  /** Version specifier as written, e.g. "==2.6.3" or ">=2.0,<3". */
  spec: string;
  /** Original manifest line. */
  raw: string;
  group: DependencyGroup;
  /** Manifest file or "manual". */
  source?: string;
}

export interface ProjectConfig {
  usesCustomCudaExtension?: boolean;
  requiresGpu?: boolean;
  usesDistributed?: boolean;
  notes?: string;
}

export interface DetectedItem {
  key: string;
  label: string;
  kind: 'framework' | 'runtime' | 'extension' | 'library' | 'tooling';
  vendor: 'cuda' | 'rocm' | 'xpu' | 'sycl' | 'any';
  evidence: string;
}

export interface ProjectSignals {
  frameworks: string[];
  cuda: boolean;
  rocm: boolean;
  xpu: boolean;
  sycl: boolean;
  triton: boolean;
  customExtensions: boolean;
  gpuRequired: boolean;
  items: DetectedItem[];
}

export interface RepoMeta {
  fullName: string;
  stars: number;
  language: string | null;
  defaultBranch: string;
  description: string | null;
  htmlUrl: string;
  fetchedAt: string;
}

export interface InspectionInfo {
  method: InspectionMethod;
  inspectedAt: string;
  files: string[];
  limitations: string[];
  repo?: RepoMeta;
}

export interface GithubManifest {
  path: string;
  manifestType: PythonManifestType | null;
  content: string | null;
  previewStatus: GithubManifestPreviewStatus;
}

export interface ProjectProfile {
  name: string;
  description?: string;
  repoUrl?: string;
  source: InputSource;
  dependencies: Dependency[];
  config: ProjectConfig;
  signals: ProjectSignals;
  inspection: InspectionInfo;
}

export interface TargetEnvironment {
  id?: string;
  name: string;
  vendor: Vendor;
  gpuModel?: string;
  os?: string;
  driverVersion?: string;
  pythonVersion?: string;
  torchVersion?: string;
  cudaVersion?: string;
  rocmVersion?: string;
  xpuVersion?: string;
  oneApiVersion?: string;
  /** "preset" means an example configuration, never a verified detection. */
  source: 'preset' | 'manual';
  presetId?: string;
  notes?: string;
}

export interface Mitigation {
  strategy:
    | 'select-backend'
    | 'upgrade-runtime'
    | 'disable-optimization'
    | 'replace-component'
    | 'cpu-fallback'
    | 'isolate-dependencies'
    | 'manual-verification';
  summary: string;
  steps: string[];
  impact: string;
  tradeoff: string;
  effort: 'low' | 'medium' | 'high';
  /** V1 never applies mitigations; this always stays false. */
  applied: false;
}

export interface Finding {
  id: string;
  ruleId: string;
  title: string;
  severity: Severity;
  category: FindingCategory;
  component: string;
  explanation: string;
  evidence: string[];
  nextStep: string;
  confidence: Confidence;
  status: FindingStatus;
  mitigation?: Mitigation;
}

export interface RiskScores {
  dependency: number;
  hardware: number;
  runtime: number;
  customKernel: number;
  overall: number;
}

export interface FindingStats {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  unknowns: number;
  checks: number;
}

export interface Analysis {
  id: string;
  createdAt: string;
  project: ProjectProfile;
  target: TargetEnvironment;
  findings: Finding[];
  risks: RiskScores;
  verdict: Verdict;
  verdictReason: string;
  summary: string;
  unknowns: string[];
  limitations: string[];
  stats: FindingStats;
  engineVersion: string;
  ruleEngineVersion: string;
  isDemo?: boolean;
  llm?: {
    status: 'not-configured' | 'generated' | 'error';
    text?: string;
    error?: string;
  };
}

/** Input accepted by POST /api/analyze. Signals are recomputed server-side. */
export interface ProjectDraft {
  name: string;
  description?: string;
  repoUrl?: string;
  source: InputSource;
  dependencies: Dependency[];
  config: ProjectConfig;
  inspection?: Partial<InspectionInfo>;
}

export interface AnalyzeRequest {
  project: ProjectDraft;
  target: TargetEnvironment;
}

export interface GithubInspectionResult {
  project: {
    name: string;
    description?: string;
    repoUrl: string;
    source: 'github';
    dependencies: Dependency[];
    manifests: GithubManifest[];
    config: ProjectConfig;
    inspection: InspectionInfo;
  };
  repo: RepoMeta;
  cuFileCount: number;
  warnings: string[];
}

export interface DiagnosticsCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'unknown';
  detail: string;
  hint?: string;
}

export interface DiagnosticsResult {
  checks: DiagnosticsCheck[];
  score: number;
  summary: string;
  missingFields: string[];
}

export interface HealthInfo {
  ok: boolean;
  engineVersion: string;
  ruleEngineVersion: string;
  llmConfigured: boolean;
  llmModel?: string;
  storage: 'json-file';
  pythonMode?: 'mock' | 'real';
}

import type { Analysis, GithubInspectionResult, HealthInfo } from '@shared/types';

export type PythonVerdict =
  | 'compatible'
  | 'incompatible'
  | 'needs_validation'
  | 'insufficient_information';
export type PythonRiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type PythonValidationStatus =
  | 'not_run'
  | 'passed'
  | 'partial'
  | 'failed'
  | 'not_applicable';
export type PythonEvidenceType =
  | 'manifest'
  | 'hardware_profile'
  | 'user_input'
  | 'system_metadata'
  | 'unknown';
export type PythonFindingSeverity = 'info' | 'low' | 'medium' | 'high' | 'critical' | 'unknown';
export type PythonConfidence = 'low' | 'medium' | 'high' | 'unknown';

export interface PythonAnalyzeRequest {
  schema_version: '1.0';
  project: {
    project_id: string;
    project_name: string;
    manifest_type: 'requirements.txt' | 'pyproject.toml' | 'environment.yml';
    source_file?: string | null;
    requirements_text: string;
  };
  hardware: {
    target_id: string;
    name: string;
    vendor: string;
    compute_backend: string | null;
    operating_system?: 'linux' | 'windows' | 'macos' | null;
    os_version?: string | null;
    architecture?: string | null;
    device_name?: string | null;
    driver_version?: string | null;
    python_version?: string | null;
    framework_versions?: Record<string, string>;
    preset_id?: string | null;
  };
}

export interface PythonFinding {
  finding_id: string;
  rule_id: string;
  category: string;
  severity: PythonFindingSeverity;
  evidence_type?: PythonEvidenceType;
  message: string;
  evidence?: PythonEvidenceItem[];
  recommendation?: string | null;
  confidence?: PythonConfidence;
  affected_dependencies?: string[];
}

export interface PythonEvidenceItem {
  evidence_type: PythonEvidenceType;
  source: string;
  description: string;
  observed_value?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface PythonAnalysisResponse {
  schema_version: '1.0';
  status: 'ok';
  mode?: 'mock' | 'real';
  result: {
    analysis_id: string;
    target_id: string;
    verdict: PythonVerdict;
    risk_level: PythonRiskLevel | null;
    findings: PythonFinding[];
    recommendations: string[];
    analysis_metadata?: Record<string, string | number | boolean | null>;
    validation_status: PythonValidationStatus;
  };
}

export class ApiError extends Error {
  status: number;
  hint?: string;
  fallback?: string;

  constructor(message: string, status = 500, hint?: string, fallback?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.hint = hint;
    this.fallback = fallback;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError('Cannot reach the AccelGuard server. Is it running on port 8787?', 0);
  }

  if (response.status === 204) return undefined as T;

  let data: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => null);
  } else {
    data = await response.text().catch(() => '');
  }

  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string; hint?: string; fallback?: string };
    throw new ApiError(
      payload.error || `Request failed with HTTP ${response.status}.`,
      response.status,
      payload.hint,
      payload.fallback,
    );
  }
  return data as T;
}

export const api = {
  health: () => request<HealthInfo>('/api/health'),
  listAnalyses: () => request<{ analyses: Analysis[] }>('/api/analyses'),
  getAnalysis: (id: string) => request<Analysis>(`/api/analyses/${id}`),
  analyze: (body: unknown) =>
    request<Analysis>('/api/analyze', { method: 'POST', body: JSON.stringify(body) }),
  analyzeWithPython: (body: PythonAnalyzeRequest) =>
    request<PythonAnalysisResponse>('/api/python/analyze', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  inspectGithub: (url: string) =>
    request<GithubInspectionResult>('/api/inspect/github', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  deleteAnalysis: (id: string) => request<void>(`/api/analyses/${id}`, { method: 'DELETE' }),
  explain: (id: string) =>
    request<Analysis>(`/api/analyses/${id}/explain`, { method: 'POST', body: JSON.stringify({}) }),
  clearData: () => request<{ ok: boolean; analyses: Analysis[] }>('/api/data/clear', { method: 'POST' }),
  restoreDemo: () => request<{ ok: boolean; analyses: Analysis[] }>('/api/data/seed', { method: 'POST' }),
};

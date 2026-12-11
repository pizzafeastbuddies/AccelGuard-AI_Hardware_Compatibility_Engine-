import type { Analysis, GithubInspectionResult, HealthInfo } from '@shared/types';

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

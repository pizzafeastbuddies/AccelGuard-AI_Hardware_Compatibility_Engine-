/** Version parsing and small compatibility helpers shared by rules and diagnostics. */

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  raw: string;
}

export function parseVersion(value?: string): ParsedVersion | null {
  if (!value) return null;
  const match = String(value).match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
    raw: String(value),
  };
}

export function versionAtLeast(value: string | undefined, major: number, minor = 0): boolean | null {
  const parsed = parseVersion(value);
  if (!parsed) return null;
  if (parsed.major !== major) return parsed.major > major;
  return parsed.minor >= minor;
}

export function shortVersion(value?: string): string {
  const parsed = parseVersion(value);
  if (!parsed) return value?.trim() || 'not specified';
  return `${parsed.major}.${parsed.minor}${parsed.patch ? `.${parsed.patch}` : ''}`;
}

/** CUDA local build tags look like +cu118 / +cu121 / +cu124. */
export function cudaTagVersion(value?: string): { major: number; minor: number } | null {
  if (!value) return null;
  const match = String(value).match(/cu(\d{2,3})/i);
  if (!match) return null;
  const digits = match[1];
  if (digits.length === 3) return { major: Number(digits.slice(0, 2)), minor: Number(digits.slice(2)) };
  return { major: Number(digits.slice(0, 1)), minor: Number(digits.slice(1)) };
}

export function rocmTagVersion(value?: string): { major: number; minor: number } | null {
  if (!value) return null;
  const match = String(value).match(/rocm[^\d]*(\d+)(?:\.(\d+))?/i);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2] ?? 0) };
}

/**
 * Conservative, widely documented PyTorch/Python windows. Marked as
 * "verify against release notes" in the UI; unknown versions return null.
 */
export function pythonTorchWindow(torchVersion?: string): { min: [number, number]; max: [number, number]; note: string } | null {
  const torch = parseVersion(torchVersion);
  if (!torch) return null;
  if (torch.major > 2 || (torch.major === 2 && torch.minor >= 4)) {
    return { min: [3, 9], max: [3, 12], note: 'PyTorch 2.4+ generally publishes Python 3.9–3.12 wheels.' };
  }
  if (torch.major === 2 && torch.minor >= 2) {
    return { min: [3, 8], max: [3, 12], note: 'PyTorch 2.2–2.3 generally publishes Python 3.8–3.12 wheels.' };
  }
  if (torch.major === 2 && torch.minor >= 0) {
    return { min: [3, 8], max: [3, 11], note: 'PyTorch 2.0–2.1 generally publishes Python 3.8–3.11 wheels.' };
  }
  if (torch.major === 1 && torch.minor >= 13) {
    return { min: [3, 7], max: [3, 10], note: 'PyTorch 1.13 generally publishes Python 3.7–3.10 wheels.' };
  }
  return null;
}

export function pythonCompatibility(pythonVersion?: string, torchVersion?: string): {
  status: 'ok' | 'mismatch' | 'unknown';
  detail: string;
} {
  const python = parseVersion(pythonVersion);
  const window = pythonTorchWindow(torchVersion);
  if (!python || !window) {
    return { status: 'unknown', detail: 'Python or PyTorch version is missing; compatibility could not be checked.' };
  }
  const key = python.major * 100 + python.minor;
  const minKey = window.min[0] * 100 + window.min[1];
  const maxKey = window.max[0] * 100 + window.max[1];
  if (key < minKey || key > maxKey) {
    return {
      status: 'mismatch',
      detail: `Python ${python.major}.${python.minor} is outside the typical supported window (${window.min[0]}.${window.min[1]}–${window.max[0]}.${window.max[1]}) for PyTorch ${shortVersion(torchVersion)}. ${window.note}`,
    };
  }
  return {
    status: 'ok',
    detail: `Python ${python.major}.${python.minor} falls within the typical wheel window for PyTorch ${shortVersion(torchVersion)}. ${window.note}`,
  };
}

export function cudaVersionsCompatible(tag: { major: number; minor: number }, target: string): 'match' | 'minor-mismatch' | 'major-mismatch' {
  const parsed = parseVersion(target);
  if (!parsed) return 'minor-mismatch';
  if (parsed.major !== tag.major) return 'major-mismatch';
  if (parsed.minor !== tag.minor) return 'minor-mismatch';
  return 'match';
}

export function rocmVersionsCompatible(tag: { major: number; minor: number }, target: string): 'match' | 'minor-mismatch' | 'major-mismatch' {
  const parsed = parseVersion(target);
  if (!parsed) return 'minor-mismatch';
  if (parsed.major !== tag.major) return 'major-mismatch';
  if (parsed.minor !== tag.minor) return 'minor-mismatch';
  return 'match';
}

import { useEffect, useState } from 'react';
import type { ProjectDraft, TargetEnvironment } from '@shared/types';
import { ENVIRONMENT_PRESETS } from '@shared/presets';

const CURRENT_ENV_KEY = 'accelguard.currentEnvironment';
const DEFAULT_PRESET_KEY = 'accelguard.defaultPresetId';
const DRAFT_KEY = 'accelguard.analysisDraft';

export type SourceTab = 'github' | 'paste' | 'upload';

export interface AnalysisDraft {
  project?: Partial<ProjectDraft>;
  target?: TargetEnvironment;
  sourceTab?: SourceTab;
  demo?: boolean;
}

function readJSON<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Local storage may be unavailable (private mode); the app still works.
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function getCurrentEnvironment(): TargetEnvironment | null {
  return readJSON<TargetEnvironment>(CURRENT_ENV_KEY);
}

export function setCurrentEnvironment(env: TargetEnvironment): void {
  writeJSON(CURRENT_ENV_KEY, env);
  window.dispatchEvent(new CustomEvent('accelguard:environment'));
}

export function clearCurrentEnvironment(): void {
  remove(CURRENT_ENV_KEY);
  window.dispatchEvent(new CustomEvent('accelguard:environment'));
}

export function useCurrentEnvironment(): TargetEnvironment | null {
  const [environment, setEnvironment] = useState<TargetEnvironment | null>(() => getCurrentEnvironment());
  useEffect(() => {
    const update = () => setEnvironment(getCurrentEnvironment());
    window.addEventListener('accelguard:environment', update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener('accelguard:environment', update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return environment;
}

export function getDefaultPresetId(): string {
  return readJSON<string>(DEFAULT_PRESET_KEY) ?? 'nvidia-4090-cu124';
}

export function setDefaultPresetId(id: string): void {
  writeJSON(DEFAULT_PRESET_KEY, id);
}

export function getDefaultEnvironment(): TargetEnvironment {
  const preset = ENVIRONMENT_PRESETS.find((entry) => entry.id === getDefaultPresetId()) ?? ENVIRONMENT_PRESETS[1];
  return { ...preset.environment };
}

export function saveAnalysisDraft(draft: AnalysisDraft): void {
  writeJSON(DRAFT_KEY, draft);
}

export function readAnalysisDraft(): AnalysisDraft | null {
  return readJSON<AnalysisDraft>(DRAFT_KEY);
}

export function clearAnalysisDraft(): void {
  remove(DRAFT_KEY);
}

export function consumeAnalysisDraft(): AnalysisDraft | null {
  const draft = readAnalysisDraft();
  if (draft) clearAnalysisDraft();
  return draft;
}

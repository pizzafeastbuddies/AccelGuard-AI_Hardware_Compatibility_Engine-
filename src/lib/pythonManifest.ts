import {
  countUnicodeCodePoints,
  PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS,
  PYTHON_SOURCE_FILE_MAX_CODE_POINTS,
  type GithubManifest,
} from '../../shared/types';
import { detectManifestKind, type ManifestKind } from '../../shared/parser';
import type { PythonAnalyzeRequest } from './api';

export interface PastedPythonManifest {
  kind: Exclude<ManifestKind, 'setup'>;
  fileName: string;
  manifestType: PythonAnalyzeRequest['project']['manifest_type'];
  content: string;
}

export function resolvePastedPythonManifest(
  content: string,
  format: 'auto' | 'requirements' | 'pyproject',
): PastedPythonManifest | null {
  if (!content.trim()) return null;

  const detectedKind = format === 'auto' ? detectManifestKind(content) : format;
  const kind = detectedKind === 'setup' ? 'requirements' : detectedKind;
  const fileName: PythonAnalyzeRequest['project']['manifest_type'] = kind === 'pyproject'
    ? 'pyproject.toml'
    : kind === 'environment'
      ? 'environment.yml'
      : 'requirements.txt';

  return { kind, fileName, manifestType: fileName, content };
}

export function isGitHubManifestPreviewable(manifest: GithubManifest | undefined): boolean {
  return Boolean(
    manifest
      && manifest.previewStatus === 'available'
      && manifest.manifestType !== null
      && manifest.content !== null
      && countUnicodeCodePoints(manifest.path) <= PYTHON_SOURCE_FILE_MAX_CODE_POINTS
      && countUnicodeCodePoints(manifest.content) > 0
      && countUnicodeCodePoints(manifest.content) <= PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS,
  );
}

export function buildGitHubPythonProjectRequest(
  manifests: GithubManifest[],
  selectedPath: string,
  projectId: string,
  projectName: string,
): PythonAnalyzeRequest['project'] | null {
  const selected = manifests.find((manifest) => manifest.path === selectedPath);
  if (!isGitHubManifestPreviewable(selected) || !selected || !selected.manifestType || selected.content === null) {
    return null;
  }

  return {
    project_id: projectId,
    project_name: projectName,
    manifest_type: selected.manifestType,
    source_file: selected.path,
    requirements_text: selected.content,
  };
}

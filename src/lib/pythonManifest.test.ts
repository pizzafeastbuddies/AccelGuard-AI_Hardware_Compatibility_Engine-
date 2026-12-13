import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS,
  type GithubManifest,
} from '../../shared/types';
import {
  buildGitHubPythonProjectRequest,
  isGitHubManifestPreviewable,
  resolvePastedPythonManifest,
} from './pythonManifest';

describe('resolvePastedPythonManifest', () => {
  it('assigns the environment filename to auto-detected YAML', () => {
    const manifest = resolvePastedPythonManifest(
      'name: demo\ndependencies:\n  - numpy=1.26\n',
      'auto',
    );

    assert.equal(manifest?.fileName, 'environment.yml');
  });

  it('uses the environment kind and wire type for auto-detected YAML', () => {
    const manifest = resolvePastedPythonManifest(
      'name: demo\ndependencies:\n  - numpy=1.26\n',
      'auto',
    );

    assert.equal(manifest?.kind, 'environment');
    assert.equal(manifest?.manifestType, 'environment.yml');
  });

  it('preserves pasted content including surrounding whitespace and original line endings', () => {
    const content = '\r\n  \r\nname: demo\r\ndependencies:\r\n  - numpy=1.26  \r\n\r\n';
    const manifest = resolvePastedPythonManifest(content, 'auto');

    assert.equal(manifest?.content, content);
  });

  it('preserves requirements and pyproject paste behavior', () => {
    const requirements = '  torch==2.5.0\r\n';
    const pyproject = '\n[project]\ndependencies = ["requests>=2"]\n';

    assert.deepEqual(
      resolvePastedPythonManifest(requirements, 'requirements'),
      {
        kind: 'requirements',
        fileName: 'requirements.txt',
        manifestType: 'requirements.txt',
        content: requirements,
      },
    );
    assert.deepEqual(
      resolvePastedPythonManifest(pyproject, 'pyproject'),
      {
        kind: 'pyproject',
        fileName: 'pyproject.toml',
        manifestType: 'pyproject.toml',
        content: pyproject,
      },
    );
  });

  it('rejects whitespace-only pasted content', () => {
    assert.equal(resolvePastedPythonManifest(' \r\n\t ', 'auto'), null);
  });
});

describe('buildGitHubPythonProjectRequest', () => {
  it('uses only the explicitly selected manifest and preserves its content, path, and type', () => {
    const manifests: GithubManifest[] = [
      {
        path: 'requirements.txt',
        manifestType: 'requirements.txt',
        content: 'torch==2.5.0\n',
        previewStatus: 'available',
      },
      {
        path: 'subproject/pyproject.toml',
        manifestType: 'pyproject.toml',
        content: '[project]\ndependencies = ["torch==2.5.0"]\n',
        previewStatus: 'available',
      },
    ];

    const request = buildGitHubPythonProjectRequest(
      manifests,
      'subproject/pyproject.toml',
      'project-1',
      'Example project',
    );

    assert.deepEqual(request, {
      project_id: 'project-1',
      project_name: 'Example project',
      manifest_type: 'pyproject.toml',
      source_file: 'subproject/pyproject.toml',
      requirements_text: manifests[1]?.content,
    });
  });

  it('does not build a preview request for unsupported, empty, or oversized manifests', () => {
    const manifests: GithubManifest[] = [
      {
        path: 'setup.py',
        manifestType: null,
        content: null,
        previewStatus: 'unsupported',
      },
      {
        path: 'empty/requirements.txt',
        manifestType: 'requirements.txt',
        content: '',
        previewStatus: 'empty',
      },
      {
        path: 'large/requirements.txt',
        manifestType: 'requirements.txt',
        content: null,
        previewStatus: 'too_large',
      },
      {
        path: 'long/'.repeat(250) + 'requirements.txt',
        manifestType: 'requirements.txt',
        content: 'torch==2.5.0\n',
        previewStatus: 'source_path_too_long',
      },
      {
        path: 'incorrectly-marked/requirements.txt',
        manifestType: 'requirements.txt',
        content: 'x'.repeat(PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS + 1),
        previewStatus: 'available',
      },
    ];

    for (const manifest of manifests) {
      assert.equal(
        buildGitHubPythonProjectRequest(manifests, manifest.path, 'project-1', 'Example'),
        null,
      );
    }
    assert.equal(buildGitHubPythonProjectRequest(manifests, '', 'project-1', 'Example'), null);
  });

  it('counts supplementary-plane characters as one code point', () => {
    const exactLimit: GithubManifest = {
      path: 'requirements.txt',
      manifestType: 'requirements.txt',
      content: `${'x'.repeat(PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS - 1)}😀`,
      previewStatus: 'available',
    };
    const overLimit: GithubManifest = {
      ...exactLimit,
      content: `${exactLimit.content}😀`,
    };

    assert.equal(isGitHubManifestPreviewable(exactLimit), true);
    assert.equal(isGitHubManifestPreviewable(overLimit), false);
  });
});

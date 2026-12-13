import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  countUnicodeCodePoints,
  PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS,
} from '../shared/types';
import { inspectGithubRepository } from './github';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function mockRepositoryFetch(
  contents: Record<string, string>,
  rawResponseFactories: Record<string, () => Response> = {},
): void {
  const tree = Object.entries(contents).map(([path, text]) => ({
    path,
    type: 'blob',
    size: text.length,
  }));

  globalThis.fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    if (url === 'https://api.github.com/repos/example/project') {
      return new Response(JSON.stringify({
        full_name: 'example/project',
        name: 'project',
        description: null,
        stargazers_count: 0,
        language: 'Python',
        default_branch: 'main',
        html_url: 'https://github.com/example/project',
        private: false,
        size: 1,
      }), { status: 200 });
    }
    if (url.startsWith('https://api.github.com/repos/example/project/git/trees/')) {
      return new Response(JSON.stringify({ tree, truncated: false }), { status: 200 });
    }
    const rawPrefix = 'https://raw.githubusercontent.com/example/project/main/';
    if (url.startsWith(rawPrefix)) {
      const path = decodeURIComponent(url.slice(rawPrefix.length));
      const responseFactory = rawResponseFactories[path];
      if (responseFactory) return responseFactory();
      const text = contents[path];
      return text === undefined
        ? new Response('Not found', { status: 404 })
        : new Response(text, { status: 200 });
    }
    return new Response('Unexpected URL', { status: 404 });
  };
}

describe('inspectGithubRepository manifest transport', () => {
  it('returns exact supported manifest text, paths, and types while retaining dependency inspection', async () => {
    const requirements = '# Keep comments and spacing\r\ntorch==2.5.0  # pin\r\n';
    const environment = 'name: demo\r\ndependencies:\r\n  - python=3.11\r\n';
    const pyproject = '[project]\r\nname = "demo"\r\ndependencies = ["numpy>=1.26"]\r\n';
    const setup = "setup(name='demo', install_requires=['legacy>=1'])\n";
    mockRepositoryFetch({
      'requirements.txt': requirements,
      'environment.yml': environment,
      'pyproject.toml': pyproject,
      'setup.py': setup,
    });

    const result = await inspectGithubRepository('https://github.com/example/project');
    const manifests = new Map(result.project.manifests.map((manifest) => [manifest.path, manifest]));

    assert.deepEqual(manifests.get('requirements.txt'), {
      path: 'requirements.txt',
      manifestType: 'requirements.txt',
      content: requirements,
      previewStatus: 'available',
    });
    assert.deepEqual(manifests.get('environment.yml'), {
      path: 'environment.yml',
      manifestType: 'environment.yml',
      content: environment,
      previewStatus: 'available',
    });
    assert.deepEqual(manifests.get('pyproject.toml'), {
      path: 'pyproject.toml',
      manifestType: 'pyproject.toml',
      content: pyproject,
      previewStatus: 'available',
    });
    assert.deepEqual(manifests.get('setup.py'), {
      path: 'setup.py',
      manifestType: null,
      content: null,
      previewStatus: 'unsupported',
    });
    assert.ok(result.project.dependencies.some((dependency) => dependency.name === 'torch'));
    assert.ok(result.project.dependencies.some((dependency) => dependency.name === 'legacy'));
    assert.ok(result.project.inspection.files.includes('requirements.txt'));
  });

  it('marks oversized manifests unavailable for preview without dropping dependency inspection', async () => {
    const oversizedRequirements = `torch==2.5.0\n${' '.repeat(PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS)}`;
    mockRepositoryFetch({ 'requirements.txt': oversizedRequirements });

    const result = await inspectGithubRepository('https://github.com/example/project');
    const manifest = result.project.manifests[0];

    assert.equal(manifest?.path, 'requirements.txt');
    assert.equal(manifest?.manifestType, 'requirements.txt');
    assert.equal(manifest?.content, null);
    assert.equal(manifest?.previewStatus, 'too_large');
    assert.ok(result.project.dependencies.some((dependency) => dependency.name === 'torch'));
    assert.ok(result.warnings.some((warning) => warning.includes('Python preview limit')));
  });

  it('accepts exactly 100,000 Unicode code points and excludes the next code point', async () => {
    const dependencyLine = 'torch==2.5.0\n';
    const prefix = `${dependencyLine}${' '.repeat(64 * 1024 - 1 - dependencyLine.length)}😀\n`;
    const exactLimit = `${prefix}${' '.repeat(
      PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS - countUnicodeCodePoints(prefix),
    )}`;
    const overLimit = `${exactLimit}😀`;
    assert.equal(countUnicodeCodePoints(exactLimit), PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS);
    assert.equal(countUnicodeCodePoints(overLimit), PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS + 1);
    mockRepositoryFetch({
      'requirements.txt': exactLimit,
      'requirements-over-limit.txt': overLimit,
    });

    const result = await inspectGithubRepository('https://github.com/example/project');
    const manifests = new Map(result.project.manifests.map((manifest) => [manifest.path, manifest]));

    assert.equal(manifests.get('requirements.txt')?.previewStatus, 'available');
    assert.equal(manifests.get('requirements.txt')?.content, exactLimit);
    assert.equal(manifests.get('requirements-over-limit.txt')?.previewStatus, 'too_large');
    assert.equal(manifests.get('requirements-over-limit.txt')?.content, null);
  });

  it('marks a path that exceeds the Python source-file limit as unavailable', async () => {
    const longPath = `${'nested/'.repeat(150)}requirements.txt`;
    mockRepositoryFetch({ [longPath]: 'torch==2.5.0\n' });

    const result = await inspectGithubRepository('https://github.com/example/project');
    const manifest = result.project.manifests.find((entry) => entry.path === longPath);

    assert.equal(manifest?.previewStatus, 'source_path_too_long');
    assert.equal(manifest?.content, 'torch==2.5.0\n');
    assert.ok(result.warnings.some((warning) => warning.includes('source path limit')));
  });

  it('cancels the raw stream at the dependency inspection bound', async () => {
    const largeText = `torch==2.5.0\n${' '.repeat(400_001)}`;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(largeText));
      },
      cancel() {
        cancelled = true;
      },
    });
    mockRepositoryFetch(
      { 'requirements.txt': '' },
      { 'requirements.txt': () => new Response(body, { status: 200 }) },
    );

    const result = await inspectGithubRepository('https://github.com/example/project');

    assert.equal(cancelled, true);
    assert.ok(result.project.dependencies.some((dependency) => dependency.name === 'torch'));
    assert.ok(result.warnings.some((warning) => warning.includes('dependency inspection limit')));
  });

  it('handles missing raw bodies and stream read failures as unavailable manifests', async () => {
    const failedBody = () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error('read failed'));
      },
    }), { status: 200 });
    const responseFactories = [
      () => new Response(null, { status: 200 }),
      failedBody,
    ];

    for (const responseFactory of responseFactories) {
      mockRepositoryFetch(
        { 'requirements.txt': '' },
        { 'requirements.txt': responseFactory },
      );
      const result = await inspectGithubRepository('https://github.com/example/project');

      assert.equal(result.project.manifests.length, 0);
      assert.ok(result.warnings.some((warning) => warning.includes('Could not download requirements.txt')));
    }
  });
});

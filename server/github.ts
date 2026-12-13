import {
  countUnicodeCodePoints,
  PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS,
  PYTHON_SOURCE_FILE_MAX_CODE_POINTS,
} from '../shared/types';
import type {
  Dependency,
  GithubInspectionResult,
  PythonManifestType,
  RepoMeta,
} from '../shared/types';
import { detectManifestKind, parseManifest, type ManifestKind } from '../shared/parser';
import { dedupeDependencies } from '../shared/catalog';

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';

export class GithubInspectionError extends Error {
  status: number;
  hint?: string;
  constructor(message: string, status = 502, hint?: string) {
    super(message);
    this.name = 'GithubInspectionError';
    this.status = status;
    this.hint = hint;
  }
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'AccelGuard/0.1 (compatibility analysis)',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function ghFetch<T>(path: string): Promise<{ data: T; headers: Headers }> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      headers: githubHeaders(),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw new GithubInspectionError(
      'GitHub could not be reached from the AccelGuard server. Check the server network connection or use manual dependency input.',
      502,
      (error as Error).message,
    );
  }
  if (!response.ok) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    if (response.status === 404) {
      throw new GithubInspectionError(
        'Repository not found or not public. AccelGuard only inspects public GitHub repositories; use manual input instead.',
        404,
      );
    }
    if (response.status === 403 && remaining === '0') {
      throw new GithubInspectionError(
        'GitHub API rate limit reached. Try again later, configure GITHUB_TOKEN on the server, or use manual dependency input.',
        429,
      );
    }
    throw new GithubInspectionError(`GitHub API returned HTTP ${response.status}. Use manual dependency input if this persists.`, 502);
  }
  return { data: (await response.json()) as T, headers: response.headers };
}

export function parseGithubUrl(input: string): { owner: string; repo: string } {
  const value = input.trim().replace(/\.git$/i, '');
  let match = value.match(/github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i);
  if (!match) match = value.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!match) {
    throw new GithubInspectionError('Enter a GitHub repository URL such as https://github.com/owner/repository.', 400);
  }
  const owner = match[1];
  const repo = match[2].replace(/\.git$/i, '');
  if (!owner || !repo || repo === '.' || repo === '..') {
    throw new GithubInspectionError('The GitHub repository URL is not valid.', 400);
  }
  return { owner, repo };
}

interface RepoResponse {
  full_name: string;
  name: string;
  description: string | null;
  stargazers_count: number;
  language: string | null;
  default_branch: string;
  html_url: string;
  private: boolean;
  size: number;
}

interface TreeResponse {
  tree: Array<{ path: string; type: string; size?: number }>;
  truncated?: boolean;
}

const MANIFEST_PATTERN = /(^|\/)(requirements[^/]*\.txt|pyproject\.toml|setup\.py|environment\.ya?ml)$/i;
const EXCLUDED_DIRS = /(^|\/)(node_modules|\.git|vendor|third_party|site-packages|\.venv|venv|dist|build|examples?|docs?|tests?|benchmarks?)\//i;
// Preview content is retained only up to 100,000 code points. Dependency inspection
// keeps a larger bounded prefix to preserve the existing manifest-parsing behavior.
const MAX_MANIFEST_INSPECTION_CODE_POINTS = 400_000;
const MAX_MANIFEST_DECODE_CHUNK_BYTES = 64 * 1024;

interface FetchedManifestText {
  parserText: string;
  previewText: string | null;
  tooLarge: boolean;
  inspectionTruncated: boolean;
}

function takeCodePointPrefix(
  text: string,
  maxCodePoints: number,
): { prefix: string; codePoints: number; truncated: boolean } {
  let index = 0;
  let codePoints = 0;
  while (index < text.length && codePoints < maxCodePoints) {
    const codePoint = text.codePointAt(index);
    index += codePoint !== undefined && codePoint > 0xffff ? 2 : 1;
    codePoints += 1;
  }
  return {
    prefix: text.slice(0, index),
    codePoints,
    truncated: index < text.length,
  };
}

function pythonManifestType(kind: ManifestKind): PythonManifestType | null {
  switch (kind) {
    case 'requirements':
      return 'requirements.txt';
    case 'environment':
      return 'environment.yml';
    case 'pyproject':
      return 'pyproject.toml';
    case 'setup':
      return null;
  }
}

function manifestPriority(path: string): number {
  const depth = path.split('/').length - 1;
  const name = path.split('/').pop()?.toLowerCase() ?? '';
  let priority = depth * 10;
  if (name === 'requirements.txt' || name === 'pyproject.toml') priority -= 5;
  if (name === 'setup.py') priority += 2;
  if (/dev|test/i.test(path)) priority += 5;
  return priority;
}

async function fetchRaw(
  fullName: string,
  branch: string,
  filePath: string,
): Promise<FetchedManifestText | null> {
  const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
  const encodedBranch = branch.split('/').map(encodeURIComponent).join('/');
  const url = `${RAW}/${fullName}/${encodedBranch}/${encodedPath}`;
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'AccelGuard/0.1' },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return null;
    if (!response.body) return null;

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    const parserChunks: string[] = [];
    const previewChunks: string[] = [];
    let parserCodePoints = 0;
    let previewCodePoints = 0;
    let tooLarge = false;
    let inspectionTruncated = false;

    const appendDecoded = (chunk: string): boolean => {
      if (!chunk) return false;
      const parserPrefix = takeCodePointPrefix(
        chunk,
        MAX_MANIFEST_INSPECTION_CODE_POINTS - parserCodePoints,
      );
      if (parserPrefix.prefix) parserChunks.push(parserPrefix.prefix);
      parserCodePoints += parserPrefix.codePoints;

      if (parserPrefix.truncated) {
        inspectionTruncated = true;
        tooLarge = true;
        previewChunks.length = 0;
        return true;
      }

      if (!tooLarge) {
        const previewPrefix = takeCodePointPrefix(
          chunk,
          PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS - previewCodePoints,
        );
        if (previewPrefix.truncated) {
          tooLarge = true;
          previewChunks.length = 0;
          previewCodePoints = 0;
        } else {
          previewChunks.push(chunk);
          previewCodePoints += previewPrefix.codePoints;
        }
      }
      return false;
    };

    const appendBytes = (bytes: Uint8Array | undefined, flush: boolean): boolean => {
      if (bytes) {
        for (let offset = 0; offset < bytes.length; offset += MAX_MANIFEST_DECODE_CHUNK_BYTES) {
          const end = Math.min(offset + MAX_MANIFEST_DECODE_CHUNK_BYTES, bytes.length);
          if (appendDecoded(decoder.decode(bytes.subarray(offset, end), { stream: true }))) {
            return true;
          }
        }
      }
      return flush ? appendDecoded(decoder.decode()) : false;
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (appendBytes(value, done)) {
          await reader.cancel();
          break;
        }
        if (done) break;
      }
    } finally {
      reader.releaseLock();
    }

    return {
      parserText: parserChunks.join(''),
      previewText: tooLarge ? null : previewChunks.join(''),
      tooLarge,
      inspectionTruncated,
    };
  } catch {
    return null;
  }
}

export async function inspectGithubRepository(url: string): Promise<GithubInspectionResult> {
  const { owner, repo } = parseGithubUrl(url);
  const { data: repoData } = await ghFetch<RepoResponse>(`/repos/${owner}/${repo}`);
  if (repoData.private) {
    throw new GithubInspectionError('Private repositories cannot be inspected without authorization. Use manual dependency input.', 403);
  }

  const warnings: string[] = [];
  const limitations: string[] = [];
  const files: string[] = [];
  const dependencies: Dependency[] = [];
  const manifests: GithubInspectionResult['project']['manifests'] = [];
  const fetchedManifests = new Map<string, FetchedManifestText>();
  let tree: TreeResponse['tree'] = [];
  let treeTruncated = false;

  try {
    const { data: treeData } = await ghFetch<TreeResponse>(
      `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(repoData.default_branch)}?recursive=1`,
    );
    tree = treeData.tree ?? [];
    treeTruncated = Boolean(treeData.truncated);
  } catch (error) {
    warnings.push('The repository tree could not be read; only root-level manifest files were attempted.');
  }

  const cuFiles = tree.filter((entry) => entry.type === 'blob' && /\.(cu|cuh)$/i.test(entry.path));
  const manifestPaths = tree
    .filter((entry) => entry.type === 'blob' && MANIFEST_PATTERN.test(entry.path) && !EXCLUDED_DIRS.test(entry.path))
    .map((entry) => entry.path)
    .sort((a, b) => manifestPriority(a) - manifestPriority(b))
    .slice(0, 8);

  if (manifestPaths.length === 0) {
    // Fallback: try common root manifests directly.
    for (const candidate of ['requirements.txt', 'pyproject.toml', 'setup.py', 'environment.yml']) {
      const fetched = await fetchRaw(repoData.full_name, repoData.default_branch, candidate);
      if (fetched !== null) {
        manifestPaths.push(candidate);
        fetchedManifests.set(candidate, fetched);
      }
    }
  }

  for (const manifestPath of manifestPaths) {
    const fetched = fetchedManifests.get(manifestPath)
      ?? await fetchRaw(repoData.full_name, repoData.default_branch, manifestPath);
    if (fetched === null) {
      warnings.push(`Could not download ${manifestPath}.`);
      continue;
    }
    const kind = detectManifestKind(fetched.parserText, manifestPath);
    const manifestType = pythonManifestType(kind);
    const sourcePathTooLong = countUnicodeCodePoints(manifestPath) > PYTHON_SOURCE_FILE_MAX_CODE_POINTS;
    const previewStatus = manifestType === null
      ? 'unsupported'
      : sourcePathTooLong
        ? 'source_path_too_long'
      : fetched.tooLarge
        ? 'too_large'
        : fetched.previewText === ''
          ? 'empty'
          : 'available';
    const isDev = /(^|\/)(requirements[-_.]?(dev|test)|dev[-_.]?requirements)/i.test(manifestPath);
    const parsed = parseManifest(fetched.parserText, kind, manifestPath);
    if (isDev) {
      for (const dep of parsed) dep.group = 'dev';
    }
    files.push(manifestPath);
    dependencies.push(...parsed);
    manifests.push({
      path: manifestPath,
      manifestType,
      content: manifestType !== null && !fetched.tooLarge ? fetched.previewText : null,
      previewStatus,
    });
    if (previewStatus === 'too_large') {
      warnings.push(
        `${manifestPath} exceeds the ${PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS.toLocaleString()}-code-point Python preview limit; choose another manifest or paste a smaller section.`,
      );
    }
    if (sourcePathTooLong) {
      warnings.push(
        `${manifestPath} exceeds the ${PYTHON_SOURCE_FILE_MAX_CODE_POINTS.toLocaleString()}-code-point source path limit and cannot be sent for Python preview.`,
      );
    }
    if (fetched.inspectionTruncated) {
      warnings.push(
        `${manifestPath} exceeds the ${MAX_MANIFEST_INSPECTION_CODE_POINTS.toLocaleString()}-code-point dependency inspection limit; only the initial bounded prefix was inspected.`,
      );
    }
  }

  const uniqueDeps = dedupeDependencies(dependencies);

  if (files.length === 0) {
    limitations.push('No supported dependency manifest (requirements*.txt, pyproject.toml, setup.py, environment.yml) was found or downloaded. No dependency-level analysis was performed.');
    warnings.push('No dependency manifest was found. Add dependencies manually to get a meaningful result.');
  } else {
    limitations.push(
      `Inspected ${files.length} manifest file(s) from the ${repoData.default_branch} branch. Only declared dependencies were read.`,
    );
  }
  if (uniqueDeps.length === 0 && files.length > 0) {
    limitations.push('The downloaded manifests did not contain parseable Python dependencies.');
    warnings.push('Manifest files were found, but no dependencies could be parsed from them.');
  }
  if (cuFiles.length > 0) {
    limitations.push(
      `Repository tree contains ${cuFiles.length} CUDA source file(s) (.cu/.cuh). These kernels were not inspected, compiled, or tested.`,
    );
    warnings.push(`${cuFiles.length} CUDA source file(s) detected; custom-kernel risk may be understated because source was not analyzed.`);
  }
  if (treeTruncated) {
    limitations.push('The GitHub repository tree was truncated, so some manifest or CUDA source files may not have been seen.');
    warnings.push('Repository tree was truncated by GitHub; inspection may be incomplete.');
  }
  limitations.push('The repository was not cloned, built, or executed. Source code, build scripts, and runtime behavior were not analyzed.');
  limitations.push('Dependency inspection reflects the default branch at the time of inspection and may not match the version you intend to run.');

  const repoMeta: RepoMeta = {
    fullName: repoData.full_name,
    stars: repoData.stargazers_count,
    language: repoData.language,
    defaultBranch: repoData.default_branch,
    description: repoData.description,
    htmlUrl: repoData.html_url,
    fetchedAt: new Date().toISOString(),
  };

  const projectName = repoData.name.replace(/[-_]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());

  return {
    project: {
      name: projectName || repoData.full_name,
      description: repoData.description ?? undefined,
      repoUrl: repoData.html_url,
      source: 'github',
      dependencies: uniqueDeps,
      manifests,
      config: {
        usesCustomCudaExtension: cuFiles.length > 0,
        requiresGpu: cuFiles.length > 0,
      },
      inspection: {
        method: 'github-api',
        inspectedAt: new Date().toISOString(),
        files,
        limitations,
        repo: repoMeta,
      },
    },
    repo: repoMeta,
    cuFileCount: cuFiles.length,
    warnings,
  };
}

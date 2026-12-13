import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it } from 'node:test';
import { pythonAnalyzeResponseSchema, pythonAnalyzeSchema } from './schemas';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface ApiServer {
  root: string;
  baseUrl: string;
  capturePath: string;
  child: ChildProcess;
  stdout: string;
  stderr: string;
}

interface ApiServerOptions {
  mode?: string | null;
  scenario?: string;
  timeout?: string;
  executable?: (root: string) => string;
}

function pythonAnalyzeRequest(
  manifestType = 'requirements.txt',
  manifestText = 'torch==2.5.0\n',
): Record<string, unknown> {
  return {
    schema_version: '1.0',
    project: {
      project_id: 'route-project',
      project_name: 'Route test project',
      manifest_type: manifestType,
      requirements_text: manifestText,
    },
    hardware: {
      target_id: 'route-target',
      name: 'Test hardware',
      vendor: 'nvidia',
      compute_backend: null,
    },
  };
}

function pythonResponse(): Record<string, unknown> {
  return {
    schema_version: '1.0',
    status: 'ok',
    mode: 'real',
    result: {
      analysis_id: 'route-analysis',
      target_id: 'route-target',
      verdict: 'needs_validation',
      risk_level: 'medium',
      findings: [],
      recommendations: [],
      analysis_metadata: { risk_assessment: 'performed' },
      validation_status: 'not_run',
    },
  };
}

async function getAvailablePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw new Error('Could not reserve a local test port.');
  }
  const port = (address as AddressInfo).port;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  return port;
}

async function createFakeExecutable(root: string): Promise<void> {
  const script = `
const fs = require('node:fs');
const args = process.argv.slice(1);
const inputPath = args[args.indexOf('--input') + 1];
const requestText = fs.readFileSync(inputPath, 'utf8');
fs.writeFileSync(process.env.ACCELGUARD_TEST_CAPTURE, JSON.stringify({
  args,
  inputPath,
  requestText,
  pid: process.pid,
}));
const response = fs.readFileSync(process.env.ACCELGUARD_TEST_RESPONSE, 'utf8');
const scenario = process.env.ACCELGUARD_TEST_SCENARIO;

if (scenario === 'hang') {
  setInterval(() => {}, 1000);
} else if (scenario === 'nonzero') {
  process.stderr.write('SENSITIVE_ROUTE_STDERR', () => process.exit(17));
} else if (scenario === 'malformed') {
  process.stdout.write('{invalid json');
} else if (scenario === 'invalid-response') {
  process.stdout.write('{}');
} else {
  process.stdout.write(response);
}
`;
  await fs.writeFile(path.join(root, 'analyze'), script, 'utf8');
  await fs.writeFile(
    path.join(root, 'response.json'),
    JSON.stringify(pythonResponse()),
    'utf8',
  );
}

async function waitForExit(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => child.once('exit', () => resolve()));
}

async function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  await Promise.race([waitForExit(child), delay(5_000)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await waitForExit(child);
  }
}

async function startServer(options: ApiServerOptions = {}): Promise<ApiServer> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'accelguard route tests-'));
  await createFakeExecutable(root);
  const capturePath = path.join(root, 'capture.json');
  const port = await getAvailablePort();
  const env = { ...process.env };
  env.PORT = String(port);
  env.ACCELGUARD_PYTHON_MODE = options.mode ?? undefined;
  env.ACCELGUARD_PYTHON_EXECUTABLE = options.executable?.(root) ?? process.execPath;
  env.ACCELGUARD_PYTHON_TIMEOUT_MS = options.timeout ?? '5000';
  env.ACCELGUARD_TEST_SCENARIO = options.scenario ?? 'success';
  env.ACCELGUARD_TEST_CAPTURE = capturePath;
  env.ACCELGUARD_TEST_RESPONSE = path.join(root, 'response.json');
  env.TMPDIR = root;
  env.TMP = root;
  env.TEMP = root;

  const loaderUrl = pathToFileURL(
    path.join(PROJECT_ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs'),
  ).href;
  const entryPath = path.join(PROJECT_ROOT, 'server', 'index.ts');
  const child = spawn(process.execPath, ['--import', loaderUrl, entryPath], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => { stdout += chunk; });
  child.stderr?.on('data', (chunk: string) => { stderr += chunk; });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      await fs.rm(root, { recursive: true, force: true });
      throw new Error(`Test API server exited during startup.\n${stdout}\n${stderr}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(500),
      });
      if (response.ok) {
        return { root, baseUrl, capturePath, child, stdout, stderr };
      }
    } catch {
      await delay(50);
    }
  }

  await stopServer(child);
  await fs.rm(root, { recursive: true, force: true });
  throw new Error(`Test API server did not become ready.\n${stdout}\n${stderr}`);
}

async function withApiServer<T>(
  options: ApiServerOptions,
  action: (server: ApiServer) => Promise<T>,
): Promise<T> {
  const server = await startServer(options);
  try {
    return await action(server);
  } finally {
    await stopServer(server.child);
    await fs.rm(server.root, { recursive: true, force: true });
  }
}

async function postAnalyze(baseUrl: string, request: unknown): Promise<Response> {
  return fetch(`${baseUrl}/api/python/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
}

async function assertNoPythonInvocation(server: ApiServer): Promise<void> {
  await assert.rejects(fs.access(server.capturePath));
}

describe('POST /api/python/analyze', { concurrency: false }, () => {
  it('rejects invalid requests with HTTP 400 without launching Python', async () => {
    await withApiServer({ mode: 'real' }, async (server) => {
      assert.equal(pythonAnalyzeSchema.safeParse({}).success, false);
      const response = await postAnalyze(server.baseUrl, {});
      assert.equal(response.status, 400);
      await assertNoPythonInvocation(server);
    });
  });

  it('returns a schema-valid HTTP 200 response in default mock mode', async () => {
    await withApiServer({ mode: null }, async (server) => {
      const response = await postAnalyze(server.baseUrl, pythonAnalyzeRequest());
      const payload: unknown = await response.json();
      assert.equal(response.status, 200);
      const parsed = pythonAnalyzeResponseSchema.parse(payload);
      assert.equal(parsed.mode, 'mock');
      assert.equal(parsed.result.risk_level, null);
      assert.equal(parsed.result.analysis_metadata?.risk_assessment, 'not_performed');
      await assertNoPythonInvocation(server);
    });
  });

  it('supports explicitly configured mock mode', async () => {
    await withApiServer({ mode: 'mock' }, async (server) => {
      const response = await postAnalyze(server.baseUrl, pythonAnalyzeRequest());
      const payload = await response.json() as { mode?: string };
      assert.equal(response.status, 200);
      assert.equal(pythonAnalyzeResponseSchema.safeParse(payload).success, true);
      assert.equal(payload.mode, 'mock');
      const parsed = pythonAnalyzeResponseSchema.parse(payload);
      assert.equal(parsed.result.risk_level, null);
      await assertNoPythonInvocation(server);
    });
  });

  it('returns schema-valid real-mode output over HTTP', async () => {
    await withApiServer({ mode: 'real' }, async (server) => {
      const request = pythonAnalyzeRequest();
      assert.equal(pythonAnalyzeSchema.safeParse(request).success, true);
      const response = await postAnalyze(server.baseUrl, request);
      const payload: unknown = await response.json();
      assert.equal(response.status, 200);
      assert.equal(pythonAnalyzeResponseSchema.safeParse(payload).success, true);
      const capture: { requestText: string } = JSON.parse(
        await fs.readFile(server.capturePath, 'utf8'),
      ) as { requestText: string };
      assert.equal(capture.requestText, JSON.stringify(request));
    });
  });

  it('accepts and forwards all three supported manifest types over HTTP', async () => {
    await withApiServer({ mode: 'real' }, async (server) => {
      const manifests = [
        ['requirements.txt', 'torch==2.5.0\n'],
        [
          'environment.yml',
          'dependencies:\n  - python=3.11\n  - pip:\n      - torch==2.5.0\n',
        ],
        ['pyproject.toml', '[project]\ndependencies = ["torch==2.5.0"]\n'],
      ] as const;

      for (const [manifestType, manifestText] of manifests) {
        const request = pythonAnalyzeRequest(manifestType, manifestText);
        assert.equal(pythonAnalyzeSchema.safeParse(request).success, true);
        const response = await postAnalyze(server.baseUrl, request);
        const payload: unknown = await response.json();
        assert.equal(response.status, 200);
        assert.equal(pythonAnalyzeResponseSchema.safeParse(payload).success, true);
        const capture: { requestText: string } = JSON.parse(
          await fs.readFile(server.capturePath, 'utf8'),
        ) as { requestText: string };
        assert.equal(capture.requestText, JSON.stringify(request));
      }
    });
  });

  it('maps a missing real-mode executable to HTTP 503', async () => {
    await withApiServer({
      mode: 'real',
      executable: (root) => path.join(root, 'does-not-exist'),
    }, async (server) => {
      const response = await postAnalyze(server.baseUrl, pythonAnalyzeRequest());
      const payload = await response.json() as { status: string; error: string };
      assert.equal(response.status, 503);
      assert.equal(payload.status, 'error');
      assert.equal(payload.error.includes(server.root), false);
      await assertNoPythonInvocation(server);
    });
  });

  it('maps a real child-process timeout to HTTP 504', async () => {
    await withApiServer({ mode: 'real', scenario: 'hang', timeout: '1500' }, async (server) => {
      const response = await postAnalyze(server.baseUrl, pythonAnalyzeRequest());
      const payload = await response.json() as { status: string; error: string };
      assert.equal(response.status, 504);
      assert.equal(payload.status, 'error');
      assert.equal(payload.error.includes(server.root), false);
      const entries = await fs.readdir(server.root);
      assert.equal(entries.some((entry) => entry.startsWith('accelguard-')), false);
    });
  });

  it('maps a nonzero Python process exit to HTTP 502 without returning stderr', async () => {
    await withApiServer({ mode: 'real', scenario: 'nonzero' }, async (server) => {
      const response = await postAnalyze(server.baseUrl, pythonAnalyzeRequest());
      const body = await response.text();
      assert.equal(response.status, 502);
      assert.equal(body.includes('SENSITIVE_ROUTE_STDERR'), false);
    });
  });

  it('never returns HTTP 200 for malformed Python stdout', async () => {
    await withApiServer({ mode: 'real', scenario: 'malformed' }, async (server) => {
      const response = await postAnalyze(server.baseUrl, pythonAnalyzeRequest());
      const payload = await response.json() as { status: string; error: string };
      assert.equal(response.status, 502);
      assert.equal(payload.status, 'error');
      assert.equal(payload.error.includes(server.root), false);
    });
  });

  it('returns HTTP 502 for Python JSON outside the response schema', async () => {
    await withApiServer({ mode: 'real', scenario: 'invalid-response' }, async (server) => {
      const response = await postAnalyze(server.baseUrl, pythonAnalyzeRequest());
      const payload = await response.json() as { status: string };
      assert.equal(response.status, 502);
      assert.equal(payload.status, 'error');
    });
  });

  it('keeps existing health and analyses routes available', async () => {
    await withApiServer({ mode: null }, async (server) => {
      const health = await fetch(`${server.baseUrl}/api/health`);
      const analyses = await fetch(`${server.baseUrl}/api/analyses`);
      assert.equal(health.status, 200);
      assert.equal(analyses.status, 200);
    });
  });
});

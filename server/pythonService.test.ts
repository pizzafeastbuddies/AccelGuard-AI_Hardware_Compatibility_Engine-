import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, mock } from 'node:test';
import {
  getPythonProcessFailureStatus,
  PythonServiceError,
  runPythonAnalysis,
} from './pythonService';
import {
  PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS,
  PYTHON_SOURCE_FILE_MAX_CODE_POINTS,
} from '../shared/types';
import { pythonAnalyzeResponseSchema, pythonAnalyzeSchema } from './schemas';

interface FakeProcessCapture {
  args: string[];
  inputPath: string;
  requestText: string;
  inputMode: number;
  pid: number;
}

interface FakeProcess {
  root: string;
  capturePath: string;
  responsePath: string;
  pidPath: string;
}

function validPythonResponse(): Record<string, unknown> {
  return {
    schema_version: '1.0',
    status: 'ok',
    mode: 'real',
    result: {
      analysis_id: 'analysis-1',
      target_id: 'target-1',
      verdict: 'needs_validation',
      risk_level: 'medium',
      analysis_metadata: { risk_assessment: 'performed' },
      findings: [],
      recommendations: [],
      validation_status: 'not_run',
    },
  };
}

function pythonAnalyzeRequest(
  projectFields: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schema_version: '1.0',
    project: {
      project_id: 'project-1',
      project_name: 'Example',
      manifest_type: 'requirements.txt',
      requirements_text: 'torch==2.5.0\n',
      ...projectFields,
    },
    hardware: {
      target_id: 'target-1',
      name: 'Unknown hardware',
      vendor: 'nvidia',
      compute_backend: null,
    },
  };
}

async function createFakeProcess(): Promise<FakeProcess> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'accelguard test & subprocess-'));
  const capturePath = path.join(root, 'capture.json');
  const responsePath = path.join(root, 'response.json');
  const pidPath = path.join(root, 'child.pid');
  const executableScript = path.join(root, 'analyze');
  const script = `
const fs = require('node:fs');
const args = process.argv.slice(1);
const inputPath = args[args.indexOf('--input') + 1];
const requestText = fs.readFileSync(inputPath, 'utf8');
const capture = {
  args,
  inputPath,
  requestText,
  inputMode: fs.statSync(inputPath).mode & 0o777,
  pid: process.pid,
};
fs.writeFileSync(process.env.ACCELGUARD_TEST_CAPTURE, JSON.stringify(capture));
const scenario = process.env.ACCELGUARD_TEST_SCENARIO;
const response = fs.readFileSync(process.env.ACCELGUARD_TEST_RESPONSE, 'utf8');

if (scenario === 'hang') {
  fs.writeFileSync(process.env.ACCELGUARD_TEST_PID, String(process.pid));
  process.on('SIGTERM', () => process.exit(0));
  setInterval(() => {}, 1000);
} else if (scenario === 'nonzero') {
  process.stderr.write('SENSITIVE_TEST_STDERR', () => process.exit(17));
} else if (scenario === 'malformed') {
  process.stdout.write('{invalid json');
} else if (scenario === 'empty') {
  process.exitCode = 0;
} else if (scenario === 'invalid-response') {
  process.stdout.write('{}');
} else if (scenario === 'extra-output') {
  process.stdout.write('diagnostic prefix\\n' + response + '\\ndiagnostic suffix');
} else if (scenario === 'oversized') {
  process.stdout.write('x'.repeat(1_048_577));
} else {
  process.stdout.write(response);
}
`;
  await fs.writeFile(executableScript, script, 'utf8');
  await fs.writeFile(responsePath, JSON.stringify(validPythonResponse()), 'utf8');
  return { root, capturePath, responsePath, pidPath };
}

async function withEnvironment<T>(
  values: Record<string, string | undefined>,
  action: () => Promise<T>,
): Promise<T> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await action();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function withFakeProcess<T>(
  scenario: string,
  action: (fake: FakeProcess) => Promise<T>,
  options: {
    timeout?: string;
    executable?: string | ((fake: FakeProcess) => string);
    mode?: string | null;
  } = {},
): Promise<T> {
  const fake = await createFakeProcess();
  const originalCwd = process.cwd();
  process.chdir(fake.root);
  const environment: Record<string, string | undefined> = {
    ACCELGUARD_PYTHON_MODE: options.mode === null ? undefined : options.mode ?? 'real',
    ACCELGUARD_PYTHON_EXECUTABLE: typeof options.executable === 'function'
      ? options.executable(fake)
      : options.executable ?? process.execPath,
    ACCELGUARD_PYTHON_TIMEOUT_MS: options.timeout ?? '5000',
    ACCELGUARD_TEST_SCENARIO: scenario,
    ACCELGUARD_TEST_CAPTURE: fake.capturePath,
    ACCELGUARD_TEST_RESPONSE: fake.responsePath,
    ACCELGUARD_TEST_PID: fake.pidPath,
    TMPDIR: fake.root,
    TMP: fake.root,
    TEMP: fake.root,
  };
  try {
    return await withEnvironment(environment, () => action(fake));
  } finally {
    process.chdir(originalCwd);
    await fs.rm(fake.root, { recursive: true, force: true });
  }
}

async function readFakeCapture(fake: FakeProcess): Promise<FakeProcessCapture> {
  return JSON.parse(await fs.readFile(fake.capturePath, 'utf8')) as FakeProcessCapture;
}

async function assertTemporaryDirectoryRemoved(fake: FakeProcess): Promise<void> {
  const entries = await fs.readdir(fake.root);
  assert.deepEqual(entries.filter((entry) => entry.startsWith('accelguard-')), []);
}

async function processIsAlive(pid: number): Promise<boolean> {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ESRCH') {
      return false;
    }
    throw error;
  }
}

describe('getPythonProcessFailureStatus', () => {
  it('maps ENOENT to service unavailable', () => {
    assert.equal(
      getPythonProcessFailureStatus(Object.assign(new Error('not found'), { code: 'ENOENT' })),
      503,
    );
  });

  it('maps Node execFile timeout indicators to gateway timeout', () => {
    assert.equal(
      getPythonProcessFailureStatus(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })),
      504,
    );
    assert.equal(
      getPythonProcessFailureStatus(
        Object.assign(new Error('timed out'), { code: null, killed: true, signal: 'SIGTERM' }),
      ),
      504,
    );
  });

  it('maps numeric exit codes and non-timeout subprocess failures to bad gateway', () => {
    assert.equal(
      getPythonProcessFailureStatus(Object.assign(new Error('process failed'), { code: 1 })),
      502,
    );
    assert.equal(
      getPythonProcessFailureStatus(
        Object.assign(new Error('output exceeded maxBuffer'), {
          code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
          killed: true,
        }),
      ),
      502,
    );
    assert.equal(getPythonProcessFailureStatus(new Error('unknown process failure')), 502);
  });
});

describe('pythonAnalyzeResponseSchema', () => {
  it('accepts mock and real response modes with Python finding structures', () => {
    const response = {
      schema_version: '1.0',
      status: 'ok',
      mode: 'real',
      result: {
        analysis_id: 'analysis-1',
        target_id: 'target-1',
        verdict: 'needs_validation',
        risk_level: 'medium',
        analysis_metadata: { risk_assessment: 'performed' },
        findings: [{
          finding_id: 'finding-1',
          rule_id: 'runtime-check',
          category: 'runtime',
          severity: 'info',
          message: 'Review the runtime version.',
          evidence: [{
            evidence_type: 'manifest',
            source: 'requirements.txt',
            description: 'Declared runtime dependency.',
            metadata: {},
          }],
        }],
        recommendations: [],
        validation_status: 'not_run',
      },
    };

    assert.equal(pythonAnalyzeResponseSchema.safeParse(response).success, true);
    const unassessedMockResponse = {
      ...response,
      mode: 'mock',
      result: {
        ...response.result,
        risk_level: null,
        analysis_metadata: { risk_assessment: 'not_performed' },
      },
    };
    assert.equal(pythonAnalyzeResponseSchema.safeParse(unassessedMockResponse).success, true);
    assert.equal(
      pythonAnalyzeResponseSchema.safeParse({
        ...unassessedMockResponse,
        result: {
          ...unassessedMockResponse.result,
          risk_level: 'medium',
        },
      }).success,
      false,
    );
    assert.equal(
      pythonAnalyzeResponseSchema.safeParse({
        ...unassessedMockResponse,
        result: {
          ...unassessedMockResponse.result,
          analysis_metadata: {},
        },
      }).success,
      false,
    );
    assert.equal(
      pythonAnalyzeResponseSchema.safeParse({
        ...response,
        result: { ...response.result, findings: [{ message: 'Malformed finding' }] },
      }).success,
      false,
    );
  });
});

describe('pythonAnalyzeRequestSchema', () => {
  it('accepts the exact Unicode code-point limit and rejects one code point over', () => {
    const exactlyAtLimit = `${'a'.repeat(PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS - 1)}😀`;
    const oneOverLimit = `${exactlyAtLimit}😀`;

    assert.equal(
      pythonAnalyzeSchema.safeParse(
        pythonAnalyzeRequest({ requirements_text: exactlyAtLimit }),
      ).success,
      true,
    );
    assert.equal(
      pythonAnalyzeSchema.safeParse(
        pythonAnalyzeRequest({ requirements_text: oneOverLimit }),
      ).success,
      false,
    );
  });

  it('validates optional source_file values consistently without trimming valid paths', () => {
    assert.equal(pythonAnalyzeSchema.safeParse(pythonAnalyzeRequest()).success, true);
    assert.equal(
      pythonAnalyzeSchema.safeParse(pythonAnalyzeRequest({ source_file: null })).success,
      true,
    );
    assert.equal(
      pythonAnalyzeSchema.safeParse(pythonAnalyzeRequest({ source_file: '' })).success,
      false,
    );
    assert.equal(
      pythonAnalyzeSchema.safeParse(pythonAnalyzeRequest({ source_file: ' \t ' })).success,
      false,
    );
    assert.equal(
      pythonAnalyzeSchema.safeParse(pythonAnalyzeRequest({ source_file: '\u0085' })).success,
      false,
    );

    const paddedPath = ' nested/requirements.txt ';
    const parsedPaddedPath = pythonAnalyzeSchema.safeParse(
      pythonAnalyzeRequest({ source_file: paddedPath }),
    );
    assert.equal(parsedPaddedPath.success, true);
    if (parsedPaddedPath.success) {
      assert.equal(parsedPaddedPath.data.project.source_file, paddedPath);
    }

    const exactPathLimit = `${'p'.repeat(PYTHON_SOURCE_FILE_MAX_CODE_POINTS - 1)}😀`;
    assert.equal(
      pythonAnalyzeSchema.safeParse(
        pythonAnalyzeRequest({ source_file: exactPathLimit }),
      ).success,
      true,
    );

    assert.equal(
      pythonAnalyzeSchema.safeParse(
        pythonAnalyzeRequest({
          source_file: `${'p'.repeat(PYTHON_SOURCE_FILE_MAX_CODE_POINTS)}😀`,
        }),
      ).success,
      false,
    );
  });
});

describe('runPythonAnalysis subprocess integration', () => {
  it('runs the configured executable with the request file and cleans up on success', async () => {
    await withFakeProcess('success', async (fake) => {
      const request = pythonAnalyzeRequest();
      const result = await runPythonAnalysis(request);
      const capture = await readFakeCapture(fake);

      assert.deepEqual(capture.args, [
        path.resolve(fake.root, 'analyze'),
        '--input',
        capture.inputPath,
      ]);
      assert.equal(path.basename(capture.inputPath), 'request.json');
      assert.equal(capture.requestText, JSON.stringify(request));
      assert.equal(pythonAnalyzeResponseSchema.safeParse(result).success, true);
      if (process.platform !== 'win32') {
        assert.equal(capture.inputMode & 0o077, 0);
      }
      await assertTemporaryDirectoryRemoved(fake);
    });
  });

  for (const testCase of [
    { scenario: 'nonzero', name: 'nonzero exit', status: 502 },
    { scenario: 'malformed', name: 'malformed stdout', status: 502 },
    { scenario: 'empty', name: 'empty stdout', status: 502 },
    { scenario: 'invalid-response', name: 'invalid response structure', status: 502 },
    { scenario: 'extra-output', name: 'extra non-JSON stdout', status: 502 },
    { scenario: 'oversized', name: 'stdout over maxBuffer', status: 502 },
  ]) {
    it(`cleans up after ${testCase.name}`, async () => {
      await withFakeProcess(testCase.scenario, async (fake) => {
        await assert.rejects(
          runPythonAnalysis(pythonAnalyzeRequest()),
          (error: unknown) => error instanceof PythonServiceError && error.status === testCase.status,
        );
        await readFakeCapture(fake);
        await assertTemporaryDirectoryRemoved(fake);
      });
    });
  }

  it('maps an actual missing executable to 503 and cleans up its input', async () => {
    await withFakeProcess('success', async (fake) => {
      await assert.rejects(
        runPythonAnalysis(pythonAnalyzeRequest()),
        (error: unknown) => error instanceof PythonServiceError && error.status === 503,
      );
      await assertTemporaryDirectoryRemoved(fake);
      await assert.rejects(fs.access(fake.capturePath));
    }, { executable: (fake) => path.join(fake.root, 'does-not-exist') });
  });

  it('validates timeout values before creating a temp directory or spawning a child', async () => {
    for (const timeout of ['0', '-1', 'NaN', 'Infinity']) {
      await withFakeProcess('success', async (fake) => {
        await assert.rejects(
          runPythonAnalysis(pythonAnalyzeRequest()),
          (error: unknown) => error instanceof PythonServiceError && error.status === 500,
        );
        await assertTemporaryDirectoryRemoved(fake);
        await assert.rejects(fs.access(fake.capturePath));
      }, { timeout });
    }
  });

  it('terminates a real timed-out child, returns 504, and removes its input', async () => {
    await withFakeProcess('hang', async (fake) => {
      await assert.rejects(
        runPythonAnalysis(pythonAnalyzeRequest()),
        (error: unknown) => error instanceof PythonServiceError && error.status === 504,
      );
      const pid = Number(await fs.readFile(fake.pidPath, 'utf8'));
      assert.ok(Number.isInteger(pid) && pid > 0);
      assert.equal(await processIsAlive(pid), false);
      await assertTemporaryDirectoryRemoved(fake);
    }, { timeout: '1500' });
  });

  it('does not expose stderr to the client or server logs', async () => {
    await withFakeProcess('nonzero', async () => {
      const originalConsoleError = console.error;
      const logged: string[] = [];
      console.error = (...args: unknown[]) => {
        logged.push(args.map((value) => String(value)).join(' '));
      };
      try {
        await assert.rejects(
          runPythonAnalysis(pythonAnalyzeRequest()),
          (error: unknown) => {
            assert.ok(error instanceof PythonServiceError);
            assert.equal(error.status, 502);
            assert.equal(error.message.includes('SENSITIVE_TEST_STDERR'), false);
            return true;
          },
        );
        assert.equal(logged.join('\n').includes('SENSITIVE_TEST_STDERR'), false);
      } finally {
        console.error = originalConsoleError;
      }
    });
  });

  it('reports cleanup failure after success without exposing the temporary path', async () => {
    await withFakeProcess('success', async (fake) => {
      const rmMock = mock.method(fs, 'rm', async () => {
        throw Object.assign(new Error('sensitive cleanup path'), { code: 'EACCES' });
      });
      const originalConsoleError = console.error;
      const logged: string[] = [];
      console.error = (...args: unknown[]) => {
        logged.push(args.map((value) => String(value)).join(' '));
      };
      try {
        await assert.rejects(
          runPythonAnalysis(pythonAnalyzeRequest()),
          (error: unknown) => {
            assert.ok(error instanceof PythonServiceError);
            assert.equal(error.status, 500);
            assert.equal(error.message.includes(fake.root), false);
            return true;
          },
        );
        const capture = await readFakeCapture(fake);
        assert.ok((await fs.readdir(fake.root)).some((entry) => entry.startsWith('accelguard-')));
        assert.equal(logged.join('\n').includes(fake.root), false);
        assert.equal(logged.join('\n').includes('sensitive cleanup path'), false);
        rmMock.mock.restore();
        await fs.rm(path.dirname(capture.inputPath), { recursive: true, force: true });
      } finally {
        rmMock.mock.restore();
        console.error = originalConsoleError;
      }
    });
  });

  it('preserves the subprocess failure when cleanup also fails', async () => {
    await withFakeProcess('nonzero', async (fake) => {
      const rmMock = mock.method(fs, 'rm', async () => {
        throw Object.assign(new Error('cleanup denied'), { code: 'EACCES' });
      });
      try {
        await assert.rejects(
          runPythonAnalysis(pythonAnalyzeRequest()),
          (error: unknown) => {
            assert.ok(error instanceof PythonServiceError);
            assert.equal(error.status, 502);
            assert.equal(error.message, 'The Python engine could not complete the analysis.');
            return true;
          },
        );
        const capture = await readFakeCapture(fake);
        rmMock.mock.restore();
        await fs.rm(path.dirname(capture.inputPath), { recursive: true, force: true });
      } finally {
        rmMock.mock.restore();
      }
    });
  });

  it('keeps mock mode as the default and does not launch a subprocess', async () => {
    await withFakeProcess('success', async (fake) => {
      const result = await runPythonAnalysis(pythonAnalyzeRequest());
      assert.equal(result.mode, 'mock');
      assert.equal(pythonAnalyzeResponseSchema.safeParse(result).success, true);
      await assert.rejects(fs.access(fake.capturePath));
      await assertTemporaryDirectoryRemoved(fake);
    }, { mode: null });
  });
});

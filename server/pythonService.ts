import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { pythonAnalyzeResponseSchema } from './schemas';

const execFileAsync = promisify(execFile);

export type PythonServiceMode = 'mock' | 'real';

export class PythonServiceError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'PythonServiceError';
  }
}

export function getPythonServiceMode(): PythonServiceMode {
  const configured = (process.env.ACCELGUARD_PYTHON_MODE || 'mock').trim().toLowerCase();
  return configured === 'real' ? 'real' : 'mock';
}

export function isPythonMockMode(): boolean {
  return getPythonServiceMode() === 'mock';
}

export function getPythonProcessFailureStatus(error: unknown): 502 | 503 | 504 {
  if (!error || typeof error !== 'object') return 502;
  const processError = error as NodeJS.ErrnoException & {
    code?: string | number | null;
    killed?: boolean;
  };

  if (processError.code === 'ENOENT') return 503;
  if (
    processError.code === 'ETIMEDOUT' ||
    (processError.code == null && processError.killed === true)
  ) {
    return 504;
  }
  return 502;
}

export async function runPythonAnalysis(request: unknown): Promise<Record<string, unknown>> {
  if (isPythonMockMode()) {
    const body = request as {
      project: { project_name: string };
      hardware: { target_id: string };
    };
    return {
      schema_version: '1.0',
      status: 'ok',
      mode: 'mock',
      result: {
        analysis_id: randomUUID(),
        target_id: body.hardware.target_id,
        verdict: 'needs_validation',
        risk_level: 'medium',
        findings: [],
        recommendations: [
          'Python engine integration is not connected yet.',
          `Received project: ${body.project.project_name}`,
        ],
        analysis_metadata: {
          engine_mode: 'mock',
        },
        validation_status: 'not_run',
      },
    };
  }

  const executable = process.env.ACCELGUARD_PYTHON_EXECUTABLE?.trim() || 'accelguard';
  const timeout = Number(process.env.ACCELGUARD_PYTHON_TIMEOUT_MS) || 30000;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'accelguard-'));
  const inputPath = path.join(tempDir, 'request.json');

  try {
    await fs.writeFile(inputPath, JSON.stringify(request), { encoding: 'utf8', mode: 0o600 });
    let stdout: string;
    try {
      const completed = await execFileAsync(executable, ['analyze', '--input', inputPath], {
        timeout,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      });
      stdout = completed.stdout;
    } catch (error) {
      const processError = error as NodeJS.ErrnoException & { code?: string | number; stderr?: string };
      const status = getPythonProcessFailureStatus(processError);
      if (status === 503) {
        throw new PythonServiceError(
          'The Python engine executable is not configured or installed.',
          status,
        );
      }
      if (status === 504) {
        throw new PythonServiceError('The Python engine timed out.', status);
      }
      console.error('[api] Python subprocess failed:', {
        executable,
        code: processError.code,
        stderr: processError.stderr,
      });
      throw new PythonServiceError('The Python engine could not complete the analysis.', status);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(stdout);
    } catch {
      console.error('[api] Python engine returned malformed JSON.');
      throw new PythonServiceError('The Python engine returned malformed JSON.', 502);
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new PythonServiceError('The Python engine returned an invalid response.', 502);
    }
    const validated = pythonAnalyzeResponseSchema.safeParse(parsed);
    if (!validated.success) {
      console.error('[api] Python engine returned a response outside the transport contract:', validated.error.issues);
      throw new PythonServiceError('The Python engine returned an invalid response.', 502);
    }
    return validated.data as unknown as Record<string, unknown>;
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch((error) => {
      console.error('[api] Could not remove Python temporary directory:', error);
    });
  }
}

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getPythonProcessFailureStatus } from './pythonService';
import { pythonAnalyzeResponseSchema } from './schemas';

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
    assert.equal(
      pythonAnalyzeResponseSchema.safeParse({ ...response, mode: 'mock' }).success,
      true,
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

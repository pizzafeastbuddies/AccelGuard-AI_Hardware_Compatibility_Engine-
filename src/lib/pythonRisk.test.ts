import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatPythonRiskLabel } from './pythonRisk';

describe('formatPythonRiskLabel', () => {
  it('labels an unassessed risk without implying a risk level', () => {
    assert.equal(formatPythonRiskLabel(null), 'Not assessed');
  });

  it('preserves assessed risk levels', () => {
    for (const riskLevel of ['low', 'medium', 'high', 'critical'] as const) {
      assert.equal(formatPythonRiskLabel(riskLevel), `${riskLevel} risk`);
    }
  });
});

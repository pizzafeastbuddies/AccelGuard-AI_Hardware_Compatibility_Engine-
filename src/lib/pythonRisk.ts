import type { PythonRiskLevel } from './api';

export function formatPythonRiskLabel(riskLevel: PythonRiskLevel | null): string {
  return riskLevel === null ? 'Not assessed' : `${riskLevel} risk`;
}

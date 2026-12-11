import type {
  Confidence,
  Finding,
  FindingCategory,
  Severity,
  TargetEnvironment,
  Verdict,
  Vendor,
} from './types';
import { VENDOR_LABELS } from './presets';

export const VERDICT_LABELS: Record<Verdict, string> = {
  'likely-compatible': 'Likely Compatible',
  'compatible-with-changes': 'Compatible with Changes',
  'high-risk': 'High Risk',
  'insufficient-information': 'Insufficient Information',
};

export const VERDICT_SHORT: Record<Verdict, string> = {
  'likely-compatible': 'Likely compatible',
  'compatible-with-changes': 'Changes required',
  'high-risk': 'High risk',
  'insufficient-information': 'Insufficient info',
};

export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Informational',
};

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Low confidence',
  unknown: 'Unknown',
};

export const CATEGORY_LABELS: Record<FindingCategory, string> = {
  backend: 'Hardware backend',
  framework: 'Framework support',
  runtime: 'Runtime / driver',
  'custom-kernel': 'Custom kernels',
  version: 'Version alignment',
  portability: 'Portability',
  optimization: 'Optional optimization',
  verification: 'Needs verification',
};

export const RISK_LABELS = {
  dependency: 'Dependency risk',
  hardware: 'Hardware backend risk',
  runtime: 'Runtime risk',
  customKernel: 'Custom kernel risk',
  overall: 'Overall risk',
} as const;

export const STRATEGY_LABELS: Record<string, string> = {
  'select-backend': 'Select a compatible backend',
  'upgrade-runtime': 'Install or configure a compatible runtime',
  'disable-optimization': 'Disable a hardware-specific optimization',
  'replace-component': 'Replace an unsupported component',
  'cpu-fallback': 'Use a CPU fallback',
  'isolate-dependencies': 'Isolate conflicting dependencies',
  'manual-verification': 'Manually verify the component',
};

export function vendorLabel(vendor: Vendor): string {
  return VENDOR_LABELS[vendor];
}

export function formatDate(iso: string, withTime = false): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
}

export function relativeDate(iso: string): string {
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  if (Number.isNaN(diff)) return 'Unknown';
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(iso);
}

export function riskTone(score: number): 'low' | 'medium' | 'high' {
  if (score >= 60) return 'high';
  if (score >= 20) return 'medium';
  return 'low';
}

export function environmentRows(env: TargetEnvironment): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [
    { label: 'Environment', value: env.name || 'Unnamed target' },
    { label: 'GPU vendor', value: VENDOR_LABELS[env.vendor] },
    { label: 'GPU model', value: env.gpuModel || 'Not specified' },
    { label: 'Operating system', value: env.os || 'Not specified' },
    { label: 'GPU driver', value: env.driverVersion || 'Not specified' },
    { label: 'Python', value: env.pythonVersion || 'Not specified' },
    { label: 'PyTorch', value: env.torchVersion || 'Not specified' },
  ];
  if (env.vendor === 'nvidia') rows.push({ label: 'CUDA', value: env.cudaVersion || 'Not specified' });
  if (env.vendor === 'amd') rows.push({ label: 'ROCm', value: env.rocmVersion || 'Not specified' });
  if (env.vendor === 'intel') {
    rows.push({ label: 'Intel XPU', value: env.xpuVersion || 'Not specified' });
    rows.push({ label: 'oneAPI', value: env.oneApiVersion || 'Not specified' });
  }
  rows.push({ label: 'Configuration source', value: env.source === 'preset' ? 'Example preset (not detected)' : 'Manual entry (not verified)' });
  return rows;
}

const esc = (value: string): string => value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

export function analysisToMarkdown(analysis: {
  id: string;
  createdAt: string;
  project: {
    name: string;
    description?: string;
    repoUrl?: string;
    source: string;
    dependencies: Array<{ name: string; spec: string; group: string }>;
    signals: { items: Array<{ key: string; label: string; evidence: string }>; frameworks: string[] };
    inspection: { method: string; files: string[]; limitations: string[] };
  };
  target: TargetEnvironment;
  findings: Finding[];
  risks: { dependency: number; hardware: number; runtime: number; customKernel: number; overall: number };
  verdict: Verdict;
  verdictReason: string;
  summary: string;
  unknowns: string[];
  limitations: string[];
  stats: { critical: number; high: number; medium: number; low: number; info: number; unknowns: number; checks: number };
  engineVersion: string;
  ruleEngineVersion: string;
  isDemo?: boolean;
  llm?: { status: string; text?: string };
}): string {
  const lines: string[] = [];
  const target = analysis.target;
  lines.push('# AccelGuard Compatibility Report');
  lines.push('');
  lines.push(`**Project:** ${analysis.project.name}`);
  if (analysis.project.repoUrl) lines.push(`**Repository:** ${analysis.project.repoUrl}`);
  lines.push(`**Analysis date:** ${new Date(analysis.createdAt).toUTCString()}`);
  lines.push(`**Verdict:** ${VERDICT_LABELS[analysis.verdict]}`);
  lines.push(`**Engine:** AccelGuard ${analysis.engineVersion} · ${analysis.ruleEngineVersion}`);
  if (analysis.isDemo) lines.push('**Label:** Demonstration scenario — not a verified test result.');
  lines.push('');
  lines.push('> Preliminary rule-based assessment. No code was executed or benchmarked. Findings do not guarantee successful execution.');
  lines.push('');

  lines.push('## 1. Project Overview');
  lines.push('');
  lines.push(analysis.project.description || 'No project description was provided.');
  lines.push('');
  lines.push(`- Input source: ${analysis.project.source}`);
  lines.push(`- Inspection method: ${analysis.project.inspection.method}`);
  lines.push(`- Manifest files: ${analysis.project.inspection.files.length > 0 ? analysis.project.inspection.files.join(', ') : 'none (manual input)'}`);
  lines.push(`- Dependencies parsed: ${analysis.project.dependencies.length}`);
  lines.push(`- Recognized frameworks: ${analysis.project.signals.frameworks.join(', ') || 'none'}`);
  lines.push('');

  lines.push('## 2. Target Environment');
  lines.push('');
  lines.push('| Field | Value |');
  lines.push('| --- | --- |');
  for (const row of environmentRows(target)) lines.push(`| ${esc(row.label)} | ${esc(row.value)} |`);
  lines.push('');

  lines.push('## 3. Detected Dependencies');
  lines.push('');
  if (analysis.project.dependencies.length === 0) {
    lines.push('_No dependencies were provided._');
  } else {
    lines.push('| Dependency | Version spec | Group | Recognized component |');
    lines.push('| --- | --- | --- | --- |');
    for (const dep of analysis.project.dependencies) {
      const item = analysis.project.signals.items.find((entry) => entry.key === dep.name);
      lines.push(`| ${esc(dep.name)} | ${esc(dep.spec || '—')} | ${dep.group} | ${esc(item?.label || 'Not cataloged')} |`);
    }
  }
  lines.push('');
  lines.push('Only dependencies in the AccelGuard catalog are interpreted. Unrecognized packages are listed but not evaluated.');
  lines.push('');

  lines.push('## 4. Compatibility Findings');
  lines.push('');
  if (analysis.findings.length === 0) {
    lines.push('_No findings were produced._');
  }
  for (const finding of analysis.findings) {
    lines.push(`### ${SEVERITY_LABELS[finding.severity]} — ${finding.title}`);
    lines.push('');
    lines.push(`- **ID:** ${finding.id} (${finding.ruleId})`);
    lines.push(`- **Affected component:** ${finding.component}`);
    lines.push(`- **Category:** ${CATEGORY_LABELS[finding.category]}`);
    lines.push(`- **Confidence:** ${CONFIDENCE_LABELS[finding.confidence]}`);
    lines.push(`- **Status:** ${finding.status}`);
    lines.push('');
    lines.push(finding.explanation);
    lines.push('');
    if (finding.evidence.length > 0) {
      lines.push('**Evidence**');
      for (const evidence of finding.evidence) lines.push(`- ${evidence}`);
      lines.push('');
    }
    lines.push(`**Recommended next step:** ${finding.nextStep}`);
    lines.push('');
    if (finding.mitigation) {
      lines.push(`**Mitigation — ${STRATEGY_LABELS[finding.mitigation.strategy] || finding.mitigation.strategy}**`);
      lines.push('');
      lines.push(finding.mitigation.summary);
      lines.push('');
      finding.mitigation.steps.forEach((step, index) => lines.push(`${index + 1}. ${step}`));
      lines.push('');
      lines.push(`- Impact: ${finding.mitigation.impact}`);
      lines.push(`- Trade-off: ${finding.mitigation.tradeoff}`);
      lines.push(`- Effort: ${finding.mitigation.effort}`);
      lines.push('- Applied: no (V1 does not modify projects)');
      lines.push('');
    }
  }

  lines.push('## 5. Predicted Risks');
  lines.push('');
  lines.push('| Risk area | Score (0–100) |');
  lines.push('| --- | --- |');
  lines.push(`| Dependency risk | ${analysis.risks.dependency} |`);
  lines.push(`| Hardware backend risk | ${analysis.risks.hardware} |`);
  lines.push(`| Runtime risk | ${analysis.risks.runtime} |`);
  lines.push(`| Custom kernel risk | ${analysis.risks.customKernel} |`);
  lines.push(`| **Overall** | **${analysis.risks.overall}** |`);
  lines.push('');
  lines.push('Scores are heuristic indicators derived from rule severity and confidence, not measured failure probabilities.');
  lines.push('');

  lines.push('## 6. Recommended Mitigation Strategies');
  lines.push('');
  const withMitigation = analysis.findings.filter((finding) => finding.mitigation);
  if (withMitigation.length === 0) {
    lines.push('_No mitigation strategies were generated. Verify unknowns and run a smoke test._');
  } else {
    withMitigation.forEach((finding, index) => {
      const m = finding.mitigation!;
      lines.push(`### ${index + 1}. ${STRATEGY_LABELS[m.strategy] || m.strategy}`);
      lines.push('');
      lines.push(`**Addresses:** ${finding.title} (${finding.id}, ${SEVERITY_LABELS[finding.severity]})`);
      lines.push('');
      lines.push(m.summary);
      lines.push('');
      m.steps.forEach((step, stepIndex) => lines.push(`${stepIndex + 1}. ${step}`));
      lines.push('');
      lines.push(`- Impact: ${m.impact}`);
      lines.push(`- Trade-off: ${m.tradeoff}`);
      lines.push(`- Effort: ${m.effort}`);
      lines.push('');
    });
    lines.push('No mitigation has been applied automatically. All recommendations require manual implementation and verification.');
    lines.push('');
  }

  lines.push('## 7. Unknowns & Limitations');
  lines.push('');
  lines.push('### Unknowns');
  if (analysis.unknowns.length === 0) {
    lines.push('- None recorded.');
  } else {
    for (const unknown of analysis.unknowns) lines.push(`- ${unknown}`);
  }
  lines.push('');
  lines.push('### Limitations');
  for (const limitation of analysis.limitations) lines.push(`- ${limitation}`);
  lines.push('');

  lines.push('## 8. Overall Assessment');
  lines.push('');
  lines.push(`**${VERDICT_LABELS[analysis.verdict]}** (risk score ${analysis.risks.overall}/100)`);
  lines.push('');
  lines.push(analysis.summary);
  lines.push('');
  lines.push(`Reason: ${analysis.verdictReason}`);
  lines.push('');
  if (analysis.llm?.status === 'generated' && analysis.llm.text) {
    lines.push('### AI Explanation (optional)');
    lines.push('');
    lines.push(analysis.llm.text);
    lines.push('');
  }
  lines.push('---');
  lines.push('');
  lines.push('Generated by AccelGuard. Understand first. Predict before execution. Mitigate selectively. Verify afterward.');
  lines.push('');
  return lines.join('\n');
}

export function reportFilename(projectName: string, createdAt: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'accelguard-report';
  const date = new Date(createdAt).toISOString().slice(0, 10);
  return `accelguard-${slug}-${date}.md`;
}

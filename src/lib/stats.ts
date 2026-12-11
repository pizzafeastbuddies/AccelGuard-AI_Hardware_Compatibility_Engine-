import type { Analysis, RiskScores, Vendor, Verdict } from '@shared/types';

export interface DashboardStats {
  totalAnalyses: number;
  totalProjects: number;
  highRisk: number;
  totalFindings: number;
  criticalFindings: number;
  unknownFindings: number;
  demoCount: number;
  verdicts: Record<Verdict, number>;
  vendors: Record<Vendor, number>;
  averageRisks: RiskScores;
}

const emptyVerdicts: Record<Verdict, number> = {
  'likely-compatible': 0,
  'compatible-with-changes': 0,
  'high-risk': 0,
  'insufficient-information': 0,
};

const emptyVendors: Record<Vendor, number> = { nvidia: 0, amd: 0, intel: 0, cpu: 0 };

export function projectKey(analysis: Analysis): string {
  return (analysis.project.repoUrl || analysis.project.name).trim().toLowerCase();
}

export function dashboardStats(analyses: Analysis[]): DashboardStats {
  const projects = new Set<string>();
  const verdicts = { ...emptyVerdicts };
  const vendors = { ...emptyVendors };
  const risks: RiskScores = { dependency: 0, hardware: 0, runtime: 0, customKernel: 0, overall: 0 };
  let criticalFindings = 0;
  let totalFindings = 0;
  let unknownFindings = 0;
  let highRisk = 0;
  let demoCount = 0;

  for (const analysis of analyses) {
    projects.add(projectKey(analysis));
    verdicts[analysis.verdict] += 1;
    vendors[analysis.target.vendor] += 1;
    criticalFindings += analysis.stats.critical;
    unknownFindings += analysis.stats.unknowns;
    totalFindings += analysis.findings.length;
    if (analysis.verdict === 'high-risk') highRisk += 1;
    if (analysis.isDemo) demoCount += 1;
    risks.dependency += analysis.risks.dependency;
    risks.hardware += analysis.risks.hardware;
    risks.runtime += analysis.risks.runtime;
    risks.customKernel += analysis.risks.customKernel;
    risks.overall += analysis.risks.overall;
  }

  const count = analyses.length || 1;
  return {
    totalAnalyses: analyses.length,
    totalProjects: projects.size,
    highRisk,
    totalFindings,
    criticalFindings,
    unknownFindings,
    demoCount,
    verdicts,
    vendors,
    averageRisks: {
      dependency: Math.round(risks.dependency / count),
      hardware: Math.round(risks.hardware / count),
      runtime: Math.round(risks.runtime / count),
      customKernel: Math.round(risks.customKernel / count),
      overall: Math.round(risks.overall / count),
    },
  };
}

export interface ProjectSummary {
  key: string;
  name: string;
  repoUrl?: string;
  source: string;
  dependencyCount: number;
  analyses: Analysis[];
  latest: Analysis;
  vendors: Vendor[];
}

export function groupProjects(analyses: Analysis[]): ProjectSummary[] {
  const groups = new Map<string, Analysis[]>();
  for (const analysis of analyses) {
    const key = projectKey(analysis);
    const list = groups.get(key) ?? [];
    list.push(analysis);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const sorted = [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      const latest = sorted[0];
      return {
        key,
        name: latest.project.name,
        repoUrl: latest.project.repoUrl,
        source: latest.project.source,
        dependencyCount: latest.project.dependencies.length,
        analyses: sorted,
        latest,
        vendors: [...new Set(sorted.map((analysis) => analysis.target.vendor))],
      };
    })
    .sort((a, b) => Date.parse(b.latest.createdAt) - Date.parse(a.latest.createdAt));
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

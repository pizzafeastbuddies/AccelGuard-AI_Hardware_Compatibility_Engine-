import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Activity,
  CircleHelp,
  Cpu,
  FileText,
  FlaskConical,
  FolderKanban,
  Plus,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useData } from '../components/providers';
import { dashboardStats } from '../lib/stats';
import { formatDate, relativeDate, RISK_LABELS, VERDICT_LABELS } from '@shared/report';
import { VENDOR_LABELS } from '@shared/presets';
import { saveAnalysisDraft } from '../lib/storage';
import { demoProjectDraft, demoTarget } from '@shared/demo';
import { Button, ButtonLink, Card, CardBody, CardHeader, EmptyState, InlineAlert, PageHeader, Skeleton, StatCard } from '../components/ui';
import { DemoBadge, VendorBadge, VerdictBadge } from '../components/badges';
import { CompatibilityDonut, RiskGauge, RiskOverview, riskTrack } from '../components/charts';
import { useToast } from '../components/Toast';
import { classNames } from '../lib/utils';

export function Dashboard() {
  const { analyses, loading, error, reload, restoreDemo } = useData();
  const navigate = useNavigate();
  const { push } = useToast();
  const [restoring, setRestoring] = useState(false);
  const stats = useMemo(() => dashboardStats(analyses), [analyses]);
  const recent = analyses.slice(0, 6);
  const demoReport = analyses.find((analysis) => analysis.isDemo && analysis.project.name.includes('SparseAttention'));
  const hasReal = analyses.some((analysis) => !analysis.isDemo);

  const openDemo = () => {
    saveAnalysisDraft({ project: demoProjectDraft(), target: demoTarget(), sourceTab: 'paste', demo: true });
    navigate('/analysis/new');
  };

  const handleRestore = async () => {
    setRestoring(true);
    try {
      await restoreDemo();
    } finally {
      setRestoring(false);
    }
  };

  if (loading && analyses.length === 0) {
    return (
      <div>
        <PageHeader eyebrow="Workspace" title="Dashboard" description="Loading compatibility workspace…" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-[104px]" />
          ))}
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-[260px] lg:col-span-2" />
          <Skeleton className="h-[260px]" />
        </div>
        <Skeleton className="mt-4 h-[300px]" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow="Workspace"
        title="Compatibility dashboard"
        description="Cross-hardware compatibility posture across analyzed AI projects. Findings are rule-based predictions, not verified execution results."
        actions={
          <>
            <Button variant="secondary" size="md" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void reload()}>
              Refresh
            </Button>
            <ButtonLink to="/analysis/new" variant="primary" icon={<Plus className="h-4 w-4" />}>
              New Analysis
            </ButtonLink>
          </>
        }
      />

      {error ? (
        <InlineAlert tone="danger" title="Could not load workspace data" className="mb-4">
          {error} Make sure the API server is running, then refresh.
        </InlineAlert>
      ) : null}

      {analyses.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ScanLine className="h-5 w-5" />}
            title="No analyses in this workspace"
            description="Profile a project, choose a target environment, and run the deterministic compatibility engine. Demonstration data is available if you want to explore first."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <ButtonLink to="/analysis/new" variant="primary" icon={<Plus className="h-4 w-4" />}>
                  Start analysis
                </ButtonLink>
                <Button variant="secondary" loading={restoring} icon={<FlaskConical className="h-4 w-4" />} onClick={() => void handleRestore()}>
                  Restore demo data
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          {stats.demoCount > 0 ? (
            <InlineAlert
              tone="info"
              title={hasReal ? `${stats.demoCount} of ${stats.totalAnalyses} records are demonstration data` : 'Showing demonstration data'}
              className="mb-4"
              action={
                <div className="flex flex-wrap gap-2">
                  {demoReport ? (
                    <ButtonLink to={`/reports/${demoReport.id}`} size="sm" variant="secondary">
                      Open XPU demo
                    </ButtonLink>
                  ) : null}
                  <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={openDemo}>
                    Load demo scenario
                  </Button>
                </div>
              }
            >
              Demonstration records are constructed examples generated by the real rule engine. They are not verified hardware tests. Run your own analysis to add real workspace history.
            </InlineAlert>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Projects analyzed"
              value={stats.totalProjects}
              hint={`${stats.totalAnalyses} analysis run${stats.totalAnalyses === 1 ? '' : 's'} recorded`}
              icon={<FolderKanban className="h-4 w-4" />}
              tone="info"
            />
            <StatCard
              label="High-risk results"
              value={stats.highRisk}
              hint={stats.highRisk > 0 ? 'Require mitigation before execution' : 'No high-risk verdicts recorded'}
              icon={<ShieldAlert className="h-4 w-4" />}
              tone={stats.highRisk > 0 ? 'bad' : 'good'}
            />
            <StatCard
              label="Critical findings"
              value={stats.criticalFindings}
              hint={`${stats.totalFindings} total findings across all analyses`}
              icon={<Activity className="h-4 w-4" />}
              tone={stats.criticalFindings > 0 ? 'warn' : 'good'}
            />
            <StatCard
              label="Open unknowns"
              value={stats.unknownFindings}
              hint="Items explicitly marked needs verification"
              icon={<CircleHelp className="h-4 w-4" />}
              tone="neutral"
            />
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-1">
              <CardHeader title="Compatibility overview" subtitle="Verdict distribution across analyses" icon={<ScanLine className="h-4 w-4" />} />
              <CardBody>
                <CompatibilityDonut counts={stats.verdicts} total={stats.totalAnalyses} />
                <div className="mt-4 border-t border-line/60 pt-3">
                  <p className="text-2xs font-semibold uppercase tracking-wider text-ink-500">Target vendors analyzed</p>
                  <div className="mt-2 space-y-2">
                    {(Object.keys(stats.vendors) as Array<keyof typeof stats.vendors>).map((vendor) => {
                      const max = Math.max(...Object.values(stats.vendors), 1);
                      return (
                        <div key={vendor} className="flex items-center gap-2">
                          <span className="w-16 shrink-0 text-2xs text-ink-400">{VENDOR_LABELS[vendor]}</span>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-base-800">
                            <div className="h-full rounded-full bg-accent-blue/70" style={{ width: `${(stats.vendors[vendor] / max) * 100}%` }} />
                          </div>
                          <span className="w-5 text-right font-mono text-2xs tabular-nums text-ink-500">{stats.vendors[vendor]}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Detected risk" subtitle="Average heuristic scores across analyses" icon={<ShieldAlert className="h-4 w-4" />} />
              <CardBody>
                <div className="flex flex-col items-center gap-4 sm:flex-row">
                  <RiskGauge score={stats.averageRisks.overall} label={RISK_LABELS.overall} />
                  <div className="w-full flex-1">
                    <RiskOverview risks={stats.averageRisks} />
                  </div>
                </div>
                <p className="mt-4 border-t border-line/60 pt-3 text-2xs leading-relaxed text-ink-500">
                  Scores aggregate rule severity and confidence. They are indicators, not measured failure probabilities.
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Quick actions" subtitle="Continue the compatibility workflow" icon={<Sparkles className="h-4 w-4" />} />
              <CardBody className="space-y-2">
                <button
                  type="button"
                  onClick={openDemo}
                  className="flex w-full items-center gap-3 rounded-lg border border-cyan-500/25 bg-cyan-500/5 px-3 py-2.5 text-left transition-colors hover:border-cyan-500/40 hover:bg-cyan-500/10"
                >
                  <FlaskConical className="h-4 w-4 shrink-0 text-accent-cyan" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-medium text-ink-200">Load Intel XPU demo scenario</span>
                    <span className="block text-2xs text-ink-500">Prefill the PyTorch CUDA → Intel XPU example</span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-ink-500" />
                </button>
                <QuickLink to="/analysis/new" icon={<Plus className="h-4 w-4" />} title="Start a new analysis" subtitle="GitHub, manifest upload, or manual input" />
                <QuickLink to="/environment" icon={<Cpu className="h-4 w-4" />} title="Configure environment" subtitle="Save the target you analyze against" />
                <QuickLink to="/diagnostics" icon={<Activity className="h-4 w-4" />} title="Run environment diagnostics" subtitle="Check for missing or inconsistent fields" />
                <QuickLink to="/reports" icon={<FileText className="h-4 w-4" />} title="Browse reports" subtitle={`${stats.totalAnalyses} report${stats.totalAnalyses === 1 ? '' : 's'} available`} />
              </CardBody>
            </Card>
          </div>

          <Card className="mt-4">
            <CardHeader
              title="Recent analyses"
              subtitle="Latest compatibility results in this workspace"
              icon={<Activity className="h-4 w-4" />}
              actions={
                <ButtonLink to="/reports" variant="ghost" size="sm" icon={<ArrowRight className="h-3.5 w-3.5" />}>
                  All reports
                </ButtonLink>
              }
            />
            {recent.length === 0 ? (
              <EmptyState icon={<FileText className="h-5 w-5" />} title="No analyses yet" description="Run your first compatibility analysis to populate this table." />
            ) : (
              <div className="overflow-x-auto">
                <table className="table-base min-w-[760px]">
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>Target</th>
                      <th>Date</th>
                      <th>Verdict</th>
                      <th>Risk</th>
                      <th className="text-right">Report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((analysis) => (
                      <tr key={analysis.id}>
                        <td>
                          <div className="flex items-center gap-2">
                            <Link to={`/reports/${analysis.id}`} className="max-w-[240px] truncate font-medium text-ink-100 hover:text-accent-blue">
                              {analysis.project.name}
                            </Link>
                            {analysis.isDemo ? <DemoBadge /> : null}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-2xs text-ink-500">
                            <span className="truncate">{analysis.project.dependencies.length} deps</span>
                            <span>·</span>
                            <span className={analysis.stats.critical > 0 ? 'text-red-300' : analysis.stats.high > 0 ? 'text-orange-300' : 'text-ink-500'}>
                              {analysis.stats.critical} critical · {analysis.stats.high} high
                            </span>
                          </div>
                        </td>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <VendorBadge vendor={analysis.target.vendor} />
                            <span className="max-w-[160px] truncate text-2xs text-ink-400">{analysis.target.name}</span>
                          </div>
                        </td>
                        <td>
                          <span className="text-xs text-ink-300" title={formatDate(analysis.createdAt, true)}>
                            {relativeDate(analysis.createdAt)}
                          </span>
                        </td>
                        <td>
                          <VerdictBadge verdict={analysis.verdict} />
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-base-800">
                              <div className={classNames('h-full rounded-full', riskTrack(analysis.risks.overall))} style={{ width: `${Math.max(3, analysis.risks.overall)}%` }} />
                            </div>
                            <span className="font-mono text-2xs tabular-nums text-ink-400">{analysis.risks.overall}</span>
                          </div>
                        </td>
                        <td className="text-right">
                          <Link
                            to={`/reports/${analysis.id}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-accent-blue hover:text-[#79a8ff]"
                          >
                            View <ArrowRight className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <p className="mt-4 text-2xs leading-relaxed text-ink-500">
            Verdicts: {Object.values(VERDICT_LABELS).join(' · ')}. All results are preliminary and require target-host verification.
          </p>
        </>
      )}
    </div>
  );
}

function QuickLink({ to, icon, title, subtitle }: { to: string; icon: React.ReactNode; title: string; subtitle: string }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 rounded-lg border border-line/70 bg-base-950/25 px-3 py-2.5 transition-colors hover:border-base-700 hover:bg-base-850/50"
    >
      <span className="text-ink-500">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium text-ink-200">{title}</span>
        <span className="block text-2xs text-ink-500">{subtitle}</span>
      </span>
      <ArrowRight className="h-3.5 w-3.5 text-ink-500" />
    </Link>
  );
}

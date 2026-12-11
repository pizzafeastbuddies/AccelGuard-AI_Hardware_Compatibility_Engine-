import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleHelp,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Info,
  Play,
  Printer,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Sparkles,
  Trash2,
  TriangleAlert,
  Wrench,
} from 'lucide-react';
import type { Severity } from '@shared/types';
import {
  CATEGORY_LABELS,
  SEVERITY_LABELS,
  STRATEGY_LABELS,
  VERDICT_LABELS,
  environmentRows,
  formatDate,
} from '@shared/report';
import { lookupCatalog } from '@shared/catalog';
import { environmentCompleteness, missingEnvFields } from '@shared/environment';
import { useData } from '../components/providers';
import { useToast } from '../components/Toast';
import { FindingCard } from '../components/FindingCard';
import { Badge, ConfidenceBadge, DemoBadge, SeverityBadge, VendorBadge, VerdictBadge } from '../components/badges';
import { RiskGauge, RiskOverview, SeverityStrip } from '../components/charts';
import {
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  InlineAlert,
  PageHeader,
  SectionHeading,
  Skeleton,
} from '../components/ui';
import { api } from '../lib/api';
import { saveAnalysisDraft } from '../lib/storage';
import { classNames, downloadMarkdown } from '../lib/utils';

type SeverityFilter = 'all' | 'critical' | 'high' | 'medium' | 'low';
type StatusFilter = 'all' | 'unknown';

export function ReportDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { analyses, loading, removeAnalysis, reload, health } = useData();
  const { push } = useToast();
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [explaining, setExplaining] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [depQuery, setDepQuery] = useState('');

  const analysis = analyses.find((entry) => entry.id === id);

  const filteredFindings = useMemo(() => {
    if (!analysis) return [];
    return analysis.findings.filter((finding) => {
      const matchesSeverity = severityFilter === 'all' || finding.severity === severityFilter;
      const matchesStatus = statusFilter === 'all' || finding.status === 'unknown';
      return matchesSeverity && matchesStatus;
    });
  }, [analysis, severityFilter, statusFilter]);

  const mitigations = useMemo(() => {
    if (!analysis) return [];
    return analysis.findings.filter((finding) => finding.mitigation);
  }, [analysis]);

  const filteredDependencies = useMemo(() => {
    if (!analysis) return [];
    if (!depQuery.trim()) return analysis.project.dependencies;
    const query = depQuery.toLowerCase();
    return analysis.project.dependencies.filter((dep) => `${dep.name} ${dep.spec} ${dep.source || ''}`.toLowerCase().includes(query));
  }, [analysis, depQuery]);

  if (loading && !analysis) {
    return (
      <div>
        <Skeleton className="h-6 w-40" />
        <Skeleton className="mt-4 h-16 w-full" />
        <Skeleton className="mt-4 h-64 w-full" />
      </div>
    );
  }

  if (!analysis) {
    return (
      <Card>
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="Report not found"
          description="This analysis may have been deleted, or the link is incorrect."
          action={<ButtonLink to="/reports" variant="primary">Back to reports</ButtonLink>}
        />
      </Card>
    );
  }

  const missing = missingEnvFields(analysis.target);
  const completeness = environmentCompleteness(analysis.target);
  const critical = analysis.findings.filter((finding) => finding.severity === 'critical' && finding.status === 'issue').length;
  const high = analysis.findings.filter((finding) => finding.severity === 'high' && finding.status === 'issue').length;

  const handleDelete = async () => {
    if (!window.confirm(`Delete the report for “${analysis.project.name}”? This cannot be undone.`)) return;
    setDeleting(true);
    try {
      await removeAnalysis(analysis.id);
      navigate('/reports');
    } finally {
      setDeleting(false);
    }
  };

  const handleRerun = () => {
    saveAnalysisDraft({
      project: {
        name: analysis.project.name,
        description: analysis.project.description,
        repoUrl: analysis.project.repoUrl,
        source: analysis.project.source,
        dependencies: analysis.project.dependencies,
        config: analysis.project.config,
        inspection: analysis.project.inspection,
      },
      target: analysis.target,
      sourceTab: analysis.project.inspection.method === 'github-api' ? 'github' : 'paste',
    });
    navigate('/analysis/new');
  };

  const handleExplain = async () => {
    setExplaining(true);
    try {
      await api.explain(analysis.id);
      await reload();
      push({ title: 'AI explanation generated', message: 'The rule-based findings were not changed.', tone: 'success' });
    } catch (error) {
      push({
        title: 'Could not generate AI explanation',
        message: error instanceof Error ? error.message : 'Unknown error',
        tone: 'error',
      });
    } finally {
      setExplaining(false);
    }
  };

  return (
    <div className="print-report">
      <div className="no-print mb-3 flex items-center gap-1.5 text-2xs text-ink-500">
        <Link to="/reports" className="hover:text-ink-200">Reports</Link>
        <span>/</span>
        <span className="truncate text-ink-400">{analysis.project.name}</span>
      </div>

      <PageHeader
        eyebrow="Compatibility report"
        title={analysis.project.name}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{analysis.target.name}</span>
            <span className="text-ink-500">·</span>
            <span>{formatDate(analysis.createdAt, true)}</span>
            <span className="text-ink-500">·</span>
            <span className="font-mono text-2xs">{analysis.engineVersion} / {analysis.ruleEngineVersion}</span>
          </span>
        }
        actions={
          <div className="no-print flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="md" icon={<Download className="h-4 w-4" />} onClick={() => downloadMarkdown(analysis)}>
              Markdown
            </Button>
            <Button variant="secondary" size="md" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>
              Print / PDF
            </Button>
            <Button variant="secondary" size="md" icon={<Play className="h-3.5 w-3.5" />} onClick={handleRerun}>
              Re-run
            </Button>
            <Button variant="danger" size="md" icon={<Trash2 className="h-4 w-4" />} loading={deleting} onClick={() => void handleDelete()}>
              Delete
            </Button>
          </div>
        }
      />

      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <VerdictBadge verdict={analysis.verdict} />
          <VendorBadge vendor={analysis.target.vendor} />
          <Badge>Risk {analysis.risks.overall}/100</Badge>
          <Badge>{analysis.stats.checks} checks</Badge>
          {analysis.isDemo ? <DemoBadge /> : null}
          {analysis.project.repoUrl ? (
            <a href={analysis.project.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-2xs text-ink-400 hover:text-accent-blue">
              Repository <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
        </div>

        {analysis.isDemo ? (
          <InlineAlert tone="info" title="Demonstration scenario">
            This record is a constructed example generated by the real rule engine. It is not a verified test result and does not describe a real repository run.
          </InlineAlert>
        ) : null}

        <Card className="overflow-hidden">
          <div className="grid gap-4 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <VerdictBadge verdict={analysis.verdict} />
                <span className="text-2xs text-ink-500">{analysis.stats.critical} critical · {analysis.stats.high} high · {analysis.stats.unknowns} unknowns</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink-200">{analysis.summary}</p>
              <p className="mt-1.5 text-2xs leading-relaxed text-ink-500">{analysis.verdictReason}</p>
            </div>
            <RiskGauge score={analysis.risks.overall} label="Overall risk" size={112} />
          </div>
          <div className="border-t border-line/60 px-4 py-2.5">
            <SeverityStrip stats={analysis.stats} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title={<span className="flex items-center gap-2"><span className="font-mono text-2xs text-ink-500">01</span> Project overview</span>}
            icon={<FileCode2 className="h-4 w-4" />}
          />
          <CardBody className="space-y-4">
            <p className="text-xs leading-relaxed text-ink-300">
              {analysis.project.description || 'No project description was provided.'}
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <OverviewItem label="Input source" value={analysis.project.source} />
              <OverviewItem label="Inspection" value={analysis.project.inspection.method === 'github-api' ? 'GitHub manifest-level' : analysis.project.inspection.method === 'file-upload' ? 'Uploaded manifest' : 'Manual input'} />
              <OverviewItem label="Dependencies" value={`${analysis.project.dependencies.length} parsed`} />
              <OverviewItem label="Frameworks" value={frameworkDisplay(analysis.project.signals.frameworks)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-line/60 bg-base-950/30 p-3">
                <p className="text-2xs font-semibold uppercase tracking-wider text-ink-500">Manifest files inspected</p>
                <p className="mt-1 font-mono text-2xs leading-relaxed text-ink-300">
                  {analysis.project.inspection.files.length > 0 ? analysis.project.inspection.files.join(', ') : 'None (manual dependency input)'}
                </p>
              </div>
              <div className="rounded-lg border border-line/60 bg-base-950/30 p-3">
                <p className="text-2xs font-semibold uppercase tracking-wider text-ink-500">Detected vendor signals</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {analysis.project.signals.cuda ? <Badge tone="border-emerald-500/25 bg-emerald-500/10 text-emerald-300">CUDA</Badge> : null}
                  {analysis.project.signals.rocm ? <Badge tone="border-red-500/25 bg-red-500/10 text-red-300">ROCm</Badge> : null}
                  {analysis.project.signals.xpu ? <Badge tone="border-cyan-500/25 bg-cyan-500/10 text-cyan-300">XPU</Badge> : null}
                  {analysis.project.signals.sycl ? <Badge tone="border-cyan-500/25 bg-cyan-500/10 text-cyan-300">SYCL</Badge> : null}
                  {analysis.project.signals.triton ? <Badge tone="border-violet-500/25 bg-violet-500/10 text-violet-300">Triton</Badge> : null}
                  {analysis.project.signals.customExtensions ? <Badge tone="border-orange-500/25 bg-orange-500/10 text-orange-300">Custom kernels</Badge> : null}
                  {!analysis.project.signals.cuda && !analysis.project.signals.rocm && !analysis.project.signals.xpu && !analysis.project.signals.sycl && !analysis.project.signals.triton && !analysis.project.signals.customExtensions ? (
                    <span className="text-2xs text-ink-500">No vendor-specific signals detected</span>
                  ) : null}
                </div>
              </div>
            </div>
            {analysis.project.config.notes ? (
              <div className="rounded-lg border border-line/60 bg-base-950/30 p-3">
                <p className="text-2xs font-semibold uppercase tracking-wider text-ink-500">Project configuration notes</p>
                <p className="mt-1 whitespace-pre-wrap text-2xs leading-relaxed text-ink-300">{analysis.project.config.notes}</p>
              </div>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={<span className="flex items-center gap-2"><span className="font-mono text-2xs text-ink-500">02</span> Target environment</span>}
            icon={<ScanLine className="h-4 w-4" />}
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {analysis.target.source === 'preset' ? <Badge tone="border-cyan-500/20 bg-cyan-500/5 text-cyan-300">Example preset</Badge> : <Badge tone="border-amber-500/20 bg-amber-500/5 text-amber-200">Manual · unverified</Badge>}
                <Badge>{completeness}% complete</Badge>
              </div>
            }
          />
          <CardBody>
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {environmentRows(analysis.target).map((row) => (
                <div key={row.label} className="flex items-start justify-between gap-3 border-b border-line/40 py-1.5">
                  <span className="text-2xs text-ink-500">{row.label}</span>
                  <span className="min-w-0 break-words text-right font-mono text-2xs text-ink-300">{row.value}</span>
                </div>
              ))}
            </div>
            {missing.length > 0 ? (
              <InlineAlert tone="warning" title="Incomplete environment information" className="mt-3">
                Missing: {missing.map((field) => field.label).join(', ')}. These gaps are reported as unknowns, not assumed compatible.
              </InlineAlert>
            ) : null}
            {analysis.target.source === 'preset' ? (
              <p className="mt-3 text-2xs leading-relaxed text-ink-500">
                This target was selected from an example preset. It is not a verified hardware detection.
              </p>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={<span className="flex items-center gap-2"><span className="font-mono text-2xs text-ink-500">03</span> Detected dependencies</span>}
            icon={<FileCode2 className="h-4 w-4" />}
            actions={
              <div className="relative">
                <input
                  value={depQuery}
                  onChange={(event) => setDepQuery(event.target.value)}
                  placeholder="Filter dependencies"
                  className="input h-7 w-44 px-2 text-2xs"
                />
              </div>
            }
          />
          {analysis.project.dependencies.length === 0 ? (
            <EmptyState icon={<FileCode2 className="h-5 w-5" />} title="No dependencies provided" description="This report cannot draw dependency-level conclusions." />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base min-w-[680px]">
                <thead>
                  <tr>
                    <th>Package</th>
                    <th>Specifier</th>
                    <th>Group</th>
                    <th>Recognized component</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDependencies.map((dep) => {
                    const catalog = lookupCatalog(dep.name);
                    return (
                      <tr key={`${dep.name}-${dep.source || ''}`}>
                        <td className="font-mono text-xs text-ink-100">{dep.name}</td>
                        <td className="font-mono text-2xs text-ink-400">{dep.spec || '—'}</td>
                        <td><Badge>{dep.group}</Badge></td>
                        <td className="text-2xs text-ink-300">{catalog?.label || <span className="text-ink-500">Not cataloged</span>}</td>
                        <td className="font-mono text-2xs text-ink-500">{dep.source || 'manual'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="border-t border-line/60 px-4 py-2.5 text-2xs leading-relaxed text-ink-500">
            Only cataloged packages are interpreted by rules. Unrecognized dependencies remain listed but are not evaluated for backend compatibility.
          </div>
        </Card>

        <div>
          <SectionHeading
            index="04"
            title="Compatibility findings"
            description={`${analysis.findings.length} rule results · ${analysis.stats.unknowns} marked needs verification`}
            actions={
              <div className="flex flex-wrap gap-1.5">
                {(['all', 'critical', 'high', 'medium', 'low'] as SeverityFilter[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setSeverityFilter(value)}
                    className={classNames(
                      'rounded-md border px-2 py-1 text-2xs font-medium transition-colors',
                      severityFilter === value ? 'border-accent-blue/40 bg-accent-blue/10 text-ink-100' : 'border-line bg-base-900/60 text-ink-400 hover:text-ink-200',
                    )}
                  >
                    {value === 'all' ? 'All' : SEVERITY_LABELS[value]}
                    <span className="ml-1 font-mono text-[9px] text-ink-500">
                      {value === 'all' ? analysis.findings.length : analysis.stats[value as Severity]}
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'all' ? 'unknown' : 'all')}
                  className={classNames(
                    'rounded-md border px-2 py-1 text-2xs font-medium transition-colors',
                    statusFilter === 'unknown' ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-line bg-base-900/60 text-ink-400 hover:text-ink-200',
                  )}
                >
                  Needs verification
                </button>
              </div>
            }
          />
          {filteredFindings.length === 0 ? (
            <Card>
              <EmptyState icon={<ShieldAlert className="h-5 w-5" />} title="No findings match this filter" description="Change the severity filter or show all results." />
            </Card>
          ) : (
            <div className="space-y-2">
              {filteredFindings.map((finding, index) => (
                <FindingCard
                  key={finding.id}
                  finding={finding}
                  defaultOpen={index < 2 && (finding.severity === 'critical' || finding.severity === 'high')}
                />
              ))}
            </div>
          )}
        </div>

        <Card>
          <CardHeader
            title={<span className="flex items-center gap-2"><span className="font-mono text-2xs text-ink-500">05</span> Predicted risks</span>}
            icon={<ShieldAlert className="h-4 w-4" />}
          />
          <CardBody>
            <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
              <div className="flex flex-col items-center gap-2">
                <RiskGauge score={analysis.risks.overall} label="Overall" />
                <div className="flex gap-2 text-2xs">
                  <span className="text-red-300">{analysis.stats.critical} critical</span>
                  <span className="text-orange-300">{analysis.stats.high} high</span>
                  <span className="text-amber-200">{analysis.stats.medium} medium</span>
                </div>
              </div>
              <div className="space-y-4">
                <RiskOverview risks={analysis.risks} />
                <p className="border-t border-line/60 pt-2.5 text-2xs leading-relaxed text-ink-500">
                  Scores are heuristic indicators derived from rule severity and confidence. They are not measured failure probabilities, and they do not guarantee successful execution.
                </p>
              </div>
            </div>
          </CardBody>
        </Card>

        <div>
          <SectionHeading
            index="06"
            title="Mitigation plan"
            description="Recommendations are proposals only. AccelGuard V1 does not rewrite code or apply changes."
            actions={<Badge tone="border-slate-500/25 bg-slate-500/10 text-slate-300">None applied</Badge>}
          />
          {mitigations.length === 0 ? (
            <Card>
              <EmptyState icon={<Wrench className="h-5 w-5" />} title="No mitigation generated" description="Verify the unknowns listed below and run a smoke test on the target." />
            </Card>
          ) : (
            <div className="space-y-2">
              {mitigations.map((finding, index) => {
                const mitigation = finding.mitigation!;
                return (
                  <Card key={finding.id}>
                    <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-start">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-base-850 font-mono text-2xs text-ink-400">
                        {String(index + 1).padStart(2, '0')}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs font-semibold text-ink-100">{STRATEGY_LABELS[mitigation.strategy] || mitigation.strategy}</p>
                          <SeverityBadge severity={finding.severity} />
                          <Badge>effort: {mitigation.effort}</Badge>
                          <Badge tone="border-slate-500/25 bg-slate-500/10 text-slate-300">Not applied</Badge>
                        </div>
                        <p className="mt-1 text-2xs leading-relaxed text-ink-400">
                          Addresses <span className="text-ink-200">{finding.title}</span> · {finding.component}
                        </p>
                        <p className="mt-1.5 text-xs leading-relaxed text-ink-300">{mitigation.summary}</p>
                        <ol className="mt-2 grid gap-1 sm:grid-cols-2">
                          {mitigation.steps.map((step, stepIndex) => (
                            <li key={stepIndex} className="flex gap-1.5 text-2xs leading-relaxed text-ink-400">
                              <span className="font-mono text-ink-500">{stepIndex + 1}.</span> {step}
                            </li>
                          ))}
                        </ol>
                        <div className="mt-2 grid gap-2 border-t border-line/60 pt-2 sm:grid-cols-2">
                          <p className="text-2xs leading-relaxed text-ink-500"><span className="font-medium text-ink-300">Impact:</span> {mitigation.impact}</p>
                          <p className="text-2xs leading-relaxed text-ink-500"><span className="font-medium text-ink-300">Trade-off:</span> {mitigation.tradeoff}</p>
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        <Card>
          <CardHeader
            title={<span className="flex items-center gap-2"><span className="font-mono text-2xs text-ink-500">07</span> Unknowns & limitations</span>}
            icon={<CircleHelp className="h-4 w-4" />}
          />
          <CardBody>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-amber-300/90">
                  <TriangleAlert className="h-3.5 w-3.5" /> Unknowns ({analysis.unknowns.length})
                </p>
                {analysis.unknowns.length === 0 ? (
                  <p className="text-2xs text-ink-500">No unknowns recorded.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {analysis.unknowns.map((unknown, index) => (
                      <li key={index} className="flex gap-2 text-2xs leading-relaxed text-ink-400">
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-400/70" />
                        {unknown}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-ink-400">
                  <Info className="h-3.5 w-3.5" /> Limitations ({analysis.limitations.length})
                </p>
                <ul className="space-y-1.5">
                  {analysis.limitations.map((limitation, index) => (
                    <li key={index} className="flex gap-2 text-2xs leading-relaxed text-ink-400">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-ink-600" />
                      {limitation}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={<span className="flex items-center gap-2"><span className="font-mono text-2xs text-ink-500">08</span> Overall assessment</span>}
            icon={<CheckCircle2 className="h-4 w-4" />}
            actions={<VerdictBadge verdict={analysis.verdict} />}
          />
          <CardBody className="space-y-4">
            <div>
              <p className="text-sm font-semibold text-ink-100">{VERDICT_LABELS[analysis.verdict]} · risk {analysis.risks.overall}/100</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-300">{analysis.summary}</p>
              <p className="mt-2 text-2xs leading-relaxed text-ink-500">{analysis.verdictReason}</p>
            </div>

            <div className="rounded-lg border border-line/70 bg-base-950/30 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-accent-violet" />
                  <p className="text-xs font-semibold text-ink-200">AI explanation (optional)</p>
                  {analysis.llm?.status === 'generated' ? <Badge tone="border-violet-500/25 bg-violet-500/10 text-violet-300">Generated</Badge> : null}
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Sparkles className="h-3.5 w-3.5" />}
                  loading={explaining}
                  disabled={!health?.llmConfigured}
                  onClick={() => void handleExplain()}
                  title={health?.llmConfigured ? 'Generate a narrative explanation from the deterministic findings' : 'Set OPENAI_API_KEY on the server to enable this optional feature'}
                >
                  {analysis.llm?.status === 'generated' ? 'Regenerate' : 'Explain with AI'}
                </Button>
              </div>
              {!health?.llmConfigured ? (
                <p className="mt-1.5 text-2xs leading-relaxed text-ink-500">
                  Not configured. The rule-based report is complete without an LLM key; see Settings for optional configuration.
                </p>
              ) : null}
              {analysis.llm?.status === 'generated' && analysis.llm.text ? (
                <div className="mt-2 whitespace-pre-wrap border-t border-line/60 pt-2 text-2xs leading-relaxed text-ink-300">{analysis.llm.text}</div>
              ) : null}
              {analysis.llm?.status === 'error' ? (
                <p className="mt-2 text-2xs text-red-300">Last AI explanation attempt failed: {analysis.llm.error}</p>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <NextStep index="1" title="Mitigate blockers" description={`${critical} critical and ${high} high-severity issues are listed in the findings section.`} />
              <NextStep index="2" title="Resolve unknowns" description={`${analysis.stats.unknowns} checks need verification on the target host.`} />
              <NextStep index="3" title="Verify on hardware" description="Run a small representative smoke test before a full workload." />
            </div>

            <p className="border-t border-line/60 pt-3 text-2xs leading-relaxed text-ink-500">
              Generated by AccelGuard {analysis.engineVersion} · {analysis.ruleEngineVersion}. This report is a preliminary rule-based assessment and does not guarantee successful execution.
            </p>
          </CardBody>
        </Card>
      </div>

      <div className="no-print mt-4 flex flex-wrap items-center justify-between gap-2">
        <ButtonLink to="/reports" variant="ghost" icon={<ArrowLeft className="h-4 w-4" />}>
          All reports
        </ButtonLink>
        <div className="flex gap-2">
          <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void reload()}>
            Refresh
          </Button>
          <ButtonLink to="/analysis/new" variant="primary" icon={<ArrowRight className="h-4 w-4" />}>
            New Analysis
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}

const frameworkNames: Record<string, string> = {
  pytorch: 'PyTorch',
  tensorflow: 'TensorFlow',
  jax: 'JAX',
  onnxruntime: 'ONNX Runtime',
  openvino: 'OpenVINO',
  paddle: 'PaddlePaddle',
  mxnet: 'MXNet',
};

function frameworkDisplay(frameworks: string[]): string {
  if (frameworks.length === 0) return 'None recognized';
  return frameworks.map((framework) => frameworkNames[framework] || framework).join(', ');
}

function OverviewItem({ label, value }: { label: string; value: string }) {  return (
    <div className="rounded-lg border border-line/60 bg-base-950/30 px-3 py-2">
      <p className="text-2xs font-semibold uppercase tracking-wider text-ink-500">{label}</p>
      <p className="mt-0.5 truncate font-mono text-2xs capitalize text-ink-300">{value}</p>
    </div>
  );
}

function NextStep({ index, title, description }: { index: string; title: string; description: string }) {
  return (
    <div className="rounded-lg border border-line/60 bg-base-950/30 p-3">
      <p className="flex items-center gap-1.5 text-2xs font-semibold text-ink-200">
        <span className="flex h-4 w-4 items-center justify-center rounded border border-line bg-base-850 font-mono text-[9px] text-ink-400">{index}</span>
        {title}
      </p>
      <p className="mt-1 text-2xs leading-relaxed text-ink-500">{description}</p>
    </div>
  );
}

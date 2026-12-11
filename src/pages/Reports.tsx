import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Download, FileText, Plus, Search, Trash2 } from 'lucide-react';
import type { Vendor, Verdict } from '@shared/types';
import { formatDate, VERDICT_LABELS } from '@shared/report';
import { VENDOR_LABELS } from '@shared/presets';
import { useData } from '../components/providers';
import { useToast } from '../components/Toast';
import { dashboardStats } from '../lib/stats';
import { downloadMarkdown } from '../lib/utils';
import { Button, ButtonLink, Card, CardHeader, EmptyState, Input, PageHeader, Select } from '../components/ui';
import { DemoBadge, VendorBadge, VerdictBadge } from '../components/badges';
import { SeverityStrip, riskTrack } from '../components/charts';
import { classNames } from '../lib/utils';

export function ReportsPage() {
  const { analyses, loading, removeAnalysis, restoreDemo } = useData();
  const { push } = useToast();
  const [query, setQuery] = useState('');
  const [verdict, setVerdict] = useState<'all' | Verdict>('all');
  const [vendor, setVendor] = useState<'all' | Vendor>('all');
  const [deleting, setDeleting] = useState<string | null>(null);
  const stats = useMemo(() => dashboardStats(analyses), [analyses]);

  const filtered = analyses.filter((analysis) => {
    const haystack = `${analysis.project.name} ${analysis.project.repoUrl || ''} ${analysis.target.name} ${analysis.target.gpuModel || ''}`.toLowerCase();
    return (
      (!query.trim() || haystack.includes(query.trim().toLowerCase())) &&
      (verdict === 'all' || analysis.verdict === verdict) &&
      (vendor === 'all' || analysis.target.vendor === vendor)
    );
  });

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`Delete the report for “${name}”? This removes the analysis from history.`)) return;
    setDeleting(id);
    try {
      await removeAnalysis(id);
    } finally {
      setDeleting(null);
    }
  };

  const handleDownload = (analysis: (typeof analyses)[number]) => {
    try {
      downloadMarkdown(analysis);
      push({ title: 'Markdown report downloaded', message: 'Open it in any Markdown viewer or print it to PDF.', tone: 'success' });
    } catch {
      push({ title: 'Export failed', message: 'Could not generate the Markdown report.', tone: 'error' });
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Output"
        title="Compatibility reports"
        description="Structured analysis history with evidence, risks, and mitigation plans. Reports can be exported as Markdown or printed to PDF."
        actions={
          <>
            <ButtonLink to="/projects" variant="secondary" size="md">Projects</ButtonLink>
            <ButtonLink to="/analysis/new" variant="primary" icon={<Plus className="h-4 w-4" />}>New Analysis</ButtonLink>
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <ReportStat label="Reports" value={analyses.length} />
        <ReportStat label="High risk" value={stats.verdicts['high-risk']} tone="text-red-300" />
        <ReportStat label="Changes required" value={stats.verdicts['compatible-with-changes']} tone="text-amber-300" />
        <ReportStat label="Demo records" value={stats.demoCount} tone="text-violet-300" />
      </div>

      <Card>
        <CardHeader
          title="Report history"
          subtitle={filtered.length === analyses.length ? `${analyses.length} report${analyses.length === 1 ? '' : 's'}` : `${filtered.length} of ${analyses.length} reports`}
          icon={<FileText className="h-4 w-4" />}
          actions={
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-500" />
                <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search reports" className="h-8 w-full pl-8 text-xs sm:w-52" />
              </div>
              <Select value={verdict} onChange={(event) => setVerdict(event.target.value as 'all' | Verdict)} className="h-8 text-xs sm:w-44">
                <option value="all">All verdicts</option>
                {(Object.keys(VERDICT_LABELS) as Verdict[]).map((value) => (
                  <option key={value} value={value}>{VERDICT_LABELS[value]}</option>
                ))}
              </Select>
              <Select value={vendor} onChange={(event) => setVendor(event.target.value as 'all' | Vendor)} className="h-8 text-xs sm:w-36">
                <option value="all">All vendors</option>
                {(Object.keys(VENDOR_LABELS) as Vendor[]).map((value) => (
                  <option key={value} value={value}>{VENDOR_LABELS[value]}</option>
                ))}
              </Select>
            </div>
          }
        />

        {loading && analyses.length === 0 ? (
          <div className="p-8 text-center text-xs text-ink-500">Loading reports…</div>
        ) : analyses.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title="No reports in history"
            description="Run an analysis to generate a structured compatibility report. Demonstration records can be restored to explore the report format."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <ButtonLink to="/analysis/new" variant="primary" icon={<Plus className="h-4 w-4" />}>New Analysis</ButtonLink>
                <Button variant="secondary" onClick={() => void restoreDemo()}>Restore demo data</Button>
              </div>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="h-5 w-5" />}
            title="No reports match these filters"
            description="Clear the search or choose different verdict/vendor filters."
            action={<Button variant="secondary" onClick={() => { setQuery(''); setVerdict('all'); setVendor('all'); }}>Clear filters</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[980px]">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Target</th>
                  <th>Analyzed</th>
                  <th>Verdict</th>
                  <th>Findings</th>
                  <th>Risk</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((analysis) => (
                  <tr key={analysis.id}>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <Link to={`/reports/${analysis.id}`} className="max-w-[250px] truncate font-medium text-ink-100 hover:text-accent-blue">
                          {analysis.project.name}
                        </Link>
                        {analysis.isDemo ? <DemoBadge /> : null}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-2xs text-ink-500">
                        <span>{analysis.project.dependencies.length} deps</span>
                        <span>·</span>
                        <span className="capitalize">{analysis.project.source}</span>
                        {analysis.llm?.status === 'generated' ? <><span>·</span><span className="text-violet-300">AI summary</span></> : null}
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <VendorBadge vendor={analysis.target.vendor} />
                        <span className="max-w-[180px] truncate text-2xs text-ink-400">{analysis.target.name}</span>
                      </div>
                      <div className="mt-0.5 text-2xs text-ink-500">{analysis.target.gpuModel || 'GPU model not set'}</div>
                    </td>
                    <td>
                      <span className="text-xs text-ink-300">{formatDate(analysis.createdAt, true)}</span>
                    </td>
                    <td><VerdictBadge verdict={analysis.verdict} /></td>
                    <td className="w-[180px]"><SeverityStrip stats={analysis.stats} /></td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-12 overflow-hidden rounded-full bg-base-800">
                          <div className={classNames('h-full rounded-full', riskTrack(analysis.risks.overall))} style={{ width: `${Math.max(3, analysis.risks.overall)}%` }} />
                        </div>
                        <span className="font-mono text-2xs tabular-nums text-ink-400">{analysis.risks.overall}</span>
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        <Link
                          to={`/reports/${analysis.id}`}
                          className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-accent-blue hover:bg-base-800"
                        >
                          View <ArrowRight className="h-3 w-3" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleDownload(analysis)}
                          className="rounded-md p-1.5 text-ink-400 hover:bg-base-800 hover:text-ink-100"
                          title="Download Markdown"
                          aria-label="Download Markdown report"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(analysis.id, analysis.project.name)}
                          disabled={deleting === analysis.id}
                          className="rounded-md p-1.5 text-ink-400 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50"
                          title="Delete report"
                          aria-label="Delete report"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function ReportStat({ label, value, tone = 'text-ink-100' }: { label: string; value: number; tone?: string }) {
  return (
    <Card className="px-4 py-3">
      <div className="flex items-baseline justify-between">
        <span className="text-2xs font-semibold uppercase tracking-wider text-ink-500">{label}</span>
        <span className={classNames('text-xl font-semibold tabular-nums', tone)}>{value}</span>
      </div>
    </Card>
  );
}

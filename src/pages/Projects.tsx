import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ExternalLink, FolderKanban, Play, Plus, Search } from 'lucide-react';
import type { Vendor } from '@shared/types';
import { VENDOR_LABELS } from '@shared/presets';
import { formatDate, relativeDate } from '@shared/report';
import { useData } from '../components/providers';
import { groupProjects, pluralize } from '../lib/stats';
import { saveAnalysisDraft } from '../lib/storage';
import { Button, ButtonLink, Card, CardHeader, EmptyState, Input, PageHeader, Select } from '../components/ui';
import { Badge, DemoBadge, VendorBadge, VerdictBadge } from '../components/badges';
import { SeverityStrip } from '../components/charts';

export function Projects() {
  const { analyses, loading, restoreDemo } = useData();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [vendor, setVendor] = useState<'all' | Vendor>('all');
  const projects = useMemo(() => groupProjects(analyses), [analyses]);

  const filtered = projects.filter((project) => {
    const haystack = `${project.name} ${project.repoUrl || ''} ${project.latest.target.name}`.toLowerCase();
    const matchesQuery = !query.trim() || haystack.includes(query.trim().toLowerCase());
    const matchesVendor = vendor === 'all' || project.vendors.includes(vendor);
    return matchesQuery && matchesVendor;
  });

  const rerun = (project: (typeof projects)[number]) => {
    const latest = project.latest;
    saveAnalysisDraft({
      project: {
        name: latest.project.name,
        description: latest.project.description,
        repoUrl: latest.project.repoUrl,
        source: latest.project.source,
        dependencies: latest.project.dependencies,
        config: latest.project.config,
        inspection: latest.project.inspection,
      },
      target: latest.target,
      sourceTab: latest.project.inspection.method === 'github-api' ? 'github' : 'paste',
    });
    navigate('/analysis/new');
  };

  return (
    <div>
      <PageHeader
        eyebrow="Compatibility"
        title="Projects"
        description="Projects are derived from analysis history. Re-run against a different target without re-entering dependencies."
        actions={
          <ButtonLink to="/analysis/new" variant="primary" icon={<Plus className="h-4 w-4" />}>
            New Analysis
          </ButtonLink>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <MiniStat label="Projects" value={projects.length} hint="Unique names or repositories" />
        <MiniStat label="Analyses" value={analyses.length} hint="All recorded runs" />
        <MiniStat label="Target vendors" value={new Set(analyses.map((analysis) => analysis.target.vendor)).size} hint="NVIDIA, AMD, Intel, CPU" />
      </div>

      <Card>
        <CardHeader
          title="Project inventory"
          subtitle={filtered.length === projects.length ? pluralize(projects.length, 'project') : `${filtered.length} of ${projects.length} projects`}
          icon={<FolderKanban className="h-4 w-4" />}
          actions={
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-500" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search projects"
                  className="h-8 w-full pl-8 text-xs sm:w-56"
                />
              </div>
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
          <div className="p-8 text-center text-xs text-ink-500">Loading projects…</div>
        ) : projects.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="h-5 w-5" />}
            title="No projects yet"
            description="Every analysis becomes a project record. Start a new analysis, or restore the demonstration workspace to explore."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <ButtonLink to="/analysis/new" variant="primary" icon={<Plus className="h-4 w-4" />}>New Analysis</ButtonLink>
                <Button variant="secondary" onClick={() => void restoreDemo()}>Restore demo data</Button>
              </div>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState icon={<Search className="h-5 w-5" />} title="No matching projects" description="Try a different search term or vendor filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[980px]">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Input</th>
                  <th>Analyses</th>
                  <th>Latest verdict</th>
                  <th>Targets</th>
                  <th>Last analyzed</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((project) => (
                  <tr key={project.key}>
                    <td>
                      <div className="flex items-start gap-2">
                        <FolderKanban className="mt-0.5 h-4 w-4 shrink-0 text-ink-500" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link to={`/reports/${project.latest.id}`} className="max-w-[260px] truncate font-medium text-ink-100 hover:text-accent-blue">
                              {project.name}
                            </Link>
                            {project.latest.isDemo ? <DemoBadge /> : null}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-2xs text-ink-500">
                            <span>{project.dependencyCount} deps</span>
                            {project.repoUrl ? (
                              <>
                                <span>·</span>
                                <a href={project.repoUrl} target="_blank" rel="noreferrer" className="inline-flex max-w-[220px] items-center gap-1 truncate hover:text-accent-blue">
                                  {project.repoUrl.replace(/^https?:\/\//, '')} <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                </a>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <Badge>{project.source}</Badge>
                      <div className="mt-1 text-2xs text-ink-500">{project.latest.project.inspection.method === 'github-api' ? 'Manifest-level inspection' : project.latest.project.inspection.method === 'file-upload' ? 'Uploaded manifest' : 'Manual input'}</div>
                    </td>
                    <td>
                      <span className="font-mono text-xs text-ink-200">{project.analyses.length}</span>
                      <div className="mt-1">
                        <SeverityStrip stats={project.latest.stats} />
                      </div>
                    </td>
                    <td>
                      <VerdictBadge verdict={project.latest.verdict} />
                      <div className="mt-1 text-2xs text-ink-500">risk {project.latest.risks.overall}/100</div>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {project.vendors.map((value) => <VendorBadge key={value} vendor={value} />)}
                      </div>
                      <div className="mt-1 max-w-[190px] truncate text-2xs text-ink-500">{project.latest.target.name}</div>
                    </td>
                    <td>
                      <span className="text-xs text-ink-300" title={formatDate(project.latest.createdAt, true)}>{relativeDate(project.latest.createdAt)}</span>
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1.5">
                        <ButtonLink to={`/reports/${project.latest.id}`} size="sm" variant="ghost" icon={<ArrowRight className="h-3.5 w-3.5" />}>
                          Report
                        </ButtonLink>
                        <Button size="sm" variant="secondary" icon={<Play className="h-3 w-3" />} onClick={() => rerun(project)}>
                          Re-run
                        </Button>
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

function MiniStat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <Card className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-2xs font-semibold uppercase tracking-wider text-ink-500">{label}</span>
        <span className="text-xl font-semibold tabular-nums text-ink-100">{value}</span>
      </div>
      <p className="mt-0.5 text-2xs text-ink-500">{hint}</p>
    </Card>
  );
}

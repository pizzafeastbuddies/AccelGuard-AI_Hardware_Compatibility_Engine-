import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, AlertTriangle, CheckCircle2, CircleHelp, Play, Save, ShieldCheck, XCircle } from 'lucide-react';
import type { DiagnosticsCheck, DiagnosticsResult, TargetEnvironment } from '@shared/types';
import { runEnvironmentDiagnostics, diagnosticsLabel } from '@shared/diagnostics';
import { environmentCompleteness, missingEnvFields } from '@shared/environment';
import { VENDOR_LABELS } from '@shared/presets';
import { formatDate } from '@shared/report';
import { useCurrentEnvironment, getDefaultEnvironment, saveAnalysisDraft, setCurrentEnvironment } from '../lib/storage';
import { useToast } from '../components/Toast';
import { EnvironmentForm } from '../components/EnvironmentForm';
import { Badge, VendorBadge } from '../components/badges';
import { Button, Card, CardBody, CardHeader, EmptyState, InlineAlert, PageHeader } from '../components/ui';
import { RiskGauge } from '../components/charts';
import { classNames } from '../lib/utils';

const checkStyles: Record<DiagnosticsCheck['status'], { icon: React.ReactNode; label: string; row: string }> = {
  pass: { icon: <CheckCircle2 className="h-4 w-4 text-emerald-400" />, label: 'text-emerald-300', row: 'border-emerald-500/15' },
  warn: { icon: <AlertTriangle className="h-4 w-4 text-amber-400" />, label: 'text-amber-300', row: 'border-amber-500/15' },
  fail: { icon: <XCircle className="h-4 w-4 text-red-400" />, label: 'text-red-300', row: 'border-red-500/15' },
  unknown: { icon: <CircleHelp className="h-4 w-4 text-slate-400" />, label: 'text-slate-300', row: 'border-slate-500/15' },
};

export function DiagnosticsPage() {
  const navigate = useNavigate();
  const { push } = useToast();
  const stored = useCurrentEnvironment();
  const [environment, setEnvironment] = useState<TargetEnvironment>(() => stored ?? getDefaultEnvironment());
  const [result, setResult] = useState<DiagnosticsResult | null>(null);
  const [ranAt, setRanAt] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  const completeness = environmentCompleteness(environment);
  const missing = missingEnvFields(environment);
  const counts = useMemo(() => {
    if (!result) return { pass: 0, warn: 0, fail: 0, unknown: 0 };
    return result.checks.reduce(
      (acc, check) => ({ ...acc, [check.status]: acc[check.status] + 1 }),
      { pass: 0, warn: 0, fail: 0, unknown: 0 },
    );
  }, [result]);

  const updateEnvironment = (next: TargetEnvironment) => {
    setEnvironment(next);
    if (result) setStale(true);
  };

  const runCheck = () => {
    const next = runEnvironmentDiagnostics(environment);
    setResult(next);
    setRanAt(new Date().toISOString());
    setStale(false);
    push({
      title: 'Consistency check complete',
      message: `${next.checks.filter((check) => check.status === 'pass').length} passed · ${next.checks.filter((check) => check.status !== 'pass').length} need attention`,
      tone: next.checks.some((check) => check.status === 'fail') ? 'warning' : 'success',
    });
  };

  const save = (): boolean => {
    if (!environment.name.trim()) {
      push({ title: 'Environment label required', message: 'Name the target before saving.', tone: 'warning' });
      return false;
    }
    setCurrentEnvironment(environment);
    push({ title: 'Environment saved', tone: 'success' });
    return true;
  };

  const useInAnalysis = () => {
    if (!save()) return;
    saveAnalysisDraft({ target: environment });
    navigate('/analysis/new');
  };

  return (
    <div>
      <PageHeader
        eyebrow="Compatibility"
        title="Environment diagnostics"
        description="Check a manually entered environment for missing fields and internal contradictions. This is a configuration check, not hardware detection."
        actions={
          <>
            <Button variant="secondary" size="md" icon={<Save className="h-4 w-4" />} onClick={save}>
              Save environment
            </Button>
            <Button variant="primary" size="md" icon={<Play className="h-4 w-4" />} onClick={runCheck}>
              Run consistency check
            </Button>
          </>
        }
      />

      <InlineAlert tone="info" title="What this page can and cannot do" className="mb-4">
        AccelGuard checks the information you provide for completeness and internal consistency (for example, a PyTorch CUDA build tag against a stated CUDA version). It cannot query your GPU, driver, or installed packages from the browser. Those values require manual entry in V1.
      </InlineAlert>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Environment input"
              subtitle="Edit the target configuration, then run the check."
              icon={<ShieldCheck className="h-4 w-4" />}
              actions={stale ? <Badge tone="border-amber-500/25 bg-amber-500/10 text-amber-200">Result out of date</Badge> : null}
            />
            <CardBody>
              <EnvironmentForm value={environment} onChange={updateEnvironment} />
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/60 pt-4">
                <Button variant="primary" icon={<Activity className="h-4 w-4" />} onClick={runCheck}>
                  Run consistency check
                </Button>
                <Button variant="secondary" icon={<Play className="h-4 w-4" />} onClick={useInAnalysis}>
                  Use in new analysis
                </Button>
                <span className="text-2xs text-ink-500">No data leaves your browser for this check.</span>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Check results"
              subtitle={ranAt ? `Last run ${formatDate(ranAt, true)} · values are user-provided` : 'Run the check to evaluate the configuration'}
              icon={<Activity className="h-4 w-4" />}
              actions={
                result ? (
                  <Badge tone={counts.fail > 0 ? 'border-red-500/25 bg-red-500/10 text-red-300' : counts.warn > 0 ? 'border-amber-500/25 bg-amber-500/10 text-amber-200' : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'}>
                    {counts.fail > 0 ? `${counts.fail} missing` : counts.warn > 0 ? `${counts.warn} warning${counts.warn === 1 ? '' : 's'}` : 'Consistent'}
                  </Badge>
                ) : null
              }
            />
            {!result ? (
              <EmptyState
                icon={<Activity className="h-5 w-5" />}
                title="No check has been run"
                description="Complete the environment fields above and run the consistency check. The result validates your input; it does not prove the hardware matches."
                action={<Button variant="primary" icon={<Play className="h-4 w-4" />} onClick={runCheck}>Run check</Button>}
              />
            ) : (
              <div>
                <div className="border-b border-line/60 px-4 py-3">
                  <p className="text-xs leading-relaxed text-ink-300">{result.summary}</p>
                  {stale ? <p className="mt-1 text-2xs text-amber-300">The environment changed after this check. Re-run to refresh the result.</p> : null}
                </div>
                <div className="divide-y divide-line/40">
                  {result.checks.map((check) => {
                    const style = checkStyles[check.status];
                    return (
                      <div key={check.id} className={classNames('flex items-start gap-3 border-l-2 px-4 py-3', style.row)}>
                        <div className="mt-0.5 shrink-0">{style.icon}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-medium text-ink-200">{check.label}</p>
                            <span className={classNames('text-2xs font-medium uppercase tracking-wider', style.label)}>{diagnosticsLabel(check.status)}</span>
                          </div>
                          <p className="mt-0.5 text-2xs leading-relaxed text-ink-400">{check.detail}</p>
                          {check.hint ? <p className="mt-1 text-2xs leading-relaxed text-ink-500">{check.hint}</p> : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Diagnostic summary" icon={<Activity className="h-4 w-4" />} />
            <CardBody>
              {result ? (
                <>
                  <div className="flex flex-col items-center gap-3">
                    <RiskGauge score={result.score} label="Input consistency" />
                    <div className="grid w-full grid-cols-4 gap-2 text-center">
                      <Count label="Pass" value={counts.pass} tone="text-emerald-300" />
                      <Count label="Warn" value={counts.warn} tone="text-amber-300" />
                      <Count label="Missing" value={counts.fail} tone="text-red-300" />
                      <Count label="Unknown" value={counts.unknown} tone="text-slate-300" />
                    </div>
                  </div>
                  <p className="mt-3 border-t border-line/60 pt-3 text-2xs leading-relaxed text-ink-500">
                    Score reflects completeness and internal consistency only. It is not a compatibility or health score for the hardware.
                  </p>
                </>
              ) : (
                <p className="text-xs leading-relaxed text-ink-400">Run the check to see a consistency score and field-level results.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Configured target" icon={<ShieldCheck className="h-4 w-4" />} />
            <CardBody className="space-y-2 text-2xs">
              <div className="flex flex-wrap items-center gap-2">
                <VendorBadge vendor={environment.vendor} />
                <Badge>{VENDOR_LABELS[environment.vendor]}</Badge>
                <span className="text-ink-500">{completeness}% complete</span>
              </div>
              <p className="text-sm font-medium text-ink-100">{environment.name || 'Unnamed environment'}</p>
              <p className="leading-relaxed text-ink-400">{environment.gpuModel || 'No GPU model specified'}</p>
              <p className="leading-relaxed text-ink-500">{environment.os || 'No OS specified'}</p>
              <div className="border-t border-line/60 pt-2">
                <p className="text-ink-500">Missing required fields</p>
                <p className="mt-1 leading-relaxed text-ink-300">{missing.length > 0 ? missing.map((field) => field.label).join(', ') : 'None'}</p>
              </div>
            </CardBody>
          </Card>

          <InlineAlert tone="warning" title="Predictions remain preliminary">
            Even a fully specified environment cannot be verified from the browser. Use vendor tools on the host and a small smoke test before relying on a compatibility result.
          </InlineAlert>
        </div>
      </div>
    </div>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-md border border-line/60 bg-base-950/40 px-1 py-1.5">
      <p className={classNames('text-sm font-semibold tabular-nums', tone)}>{value}</p>
      <p className="text-[9px] uppercase tracking-wider text-ink-500">{label}</p>
    </div>
  );
}

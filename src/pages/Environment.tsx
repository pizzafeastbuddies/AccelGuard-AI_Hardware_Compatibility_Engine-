import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, CheckCircle2, Cpu, Play, Save, Server, ShieldCheck, XCircle } from 'lucide-react';
import type { TargetEnvironment } from '@shared/types';
import { environmentCompleteness, environmentSummary, missingEnvFields, requiredEnvFields } from '@shared/environment';
import { VENDOR_LABELS } from '@shared/presets';
import { useCurrentEnvironment, getDefaultEnvironment, saveAnalysisDraft, setCurrentEnvironment } from '../lib/storage';
import { useToast } from '../components/Toast';
import { EnvironmentForm } from '../components/EnvironmentForm';
import { Badge, PresetBadge, VendorBadge } from '../components/badges';
import { Button, ButtonLink, Card, CardBody, CardHeader, InlineAlert, PageHeader } from '../components/ui';
import { classNames } from '../lib/utils';

export function EnvironmentPage() {
  const navigate = useNavigate();
  const { push } = useToast();
  const stored = useCurrentEnvironment();
  const [environment, setEnvironment] = useState<TargetEnvironment>(() => stored ?? getDefaultEnvironment());
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => (stored ? JSON.stringify(stored) : ''));
  const completeness = environmentCompleteness(environment);
  const missing = missingEnvFields(environment);
  const required = requiredEnvFields(environment);
  const dirty = JSON.stringify(environment) !== savedSnapshot;
  const savedEnvironment = useMemo(() => {
    try {
      return savedSnapshot ? (JSON.parse(savedSnapshot) as TargetEnvironment) : null;
    } catch {
      return null;
    }
  }, [savedSnapshot]);

  const save = (): boolean => {
    if (!environment.name.trim()) {
      push({ title: 'Environment label required', message: 'Give this target configuration a name before saving.', tone: 'warning' });
      return false;
    }
    setCurrentEnvironment(environment);
    setSavedSnapshot(JSON.stringify(environment));
    push({ title: 'Environment saved', message: 'The saved target is available across New Analysis and Diagnostics.', tone: 'success' });
    return true;
  };

  const useInAnalysis = () => {
    if (!save()) return;
    saveAnalysisDraft({ target: environment });
    navigate('/analysis/new');
  };

  const openDiagnostics = () => {
    if (!save()) return;
    navigate('/diagnostics');
  };

  return (
    <div>
      <PageHeader
        eyebrow="Compatibility"
        title="Target environment"
        description="Configure the hardware and software environment you analyze against. Values are user-provided unless explicitly labelled otherwise."
        actions={
          <>
            <Button variant="secondary" size="md" icon={<Activity className="h-4 w-4" />} onClick={openDiagnostics}>
              Run diagnostics
            </Button>
            <Button variant="primary" size="md" icon={<Play className="h-4 w-4" />} onClick={useInAnalysis}>
              Use in new analysis
            </Button>
          </>
        }
      />

      <InlineAlert tone="info" title="No GPU detection in the browser" className="mb-4">
        Browsers cannot read GPU drivers or installed runtimes. AccelGuard treats every value on this page as user-provided configuration. A future local diagnostic agent could collect these values automatically; V1 does not claim to detect hardware.
      </InlineAlert>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader
            title="Environment configuration"
            subtitle="Select an example preset or enter the target host details."
            icon={<Server className="h-4 w-4" />}
            actions={dirty ? <Badge tone="border-amber-500/25 bg-amber-500/10 text-amber-200">Unsaved changes</Badge> : savedSnapshot ? <Badge tone="border-emerald-500/25 bg-emerald-500/10 text-emerald-300">Saved</Badge> : null}
          />
          <CardBody>
            <EnvironmentForm value={environment} onChange={setEnvironment} />
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/60 pt-4">
              <Button variant="primary" icon={<Save className="h-4 w-4" />} onClick={save} disabled={!dirty && Boolean(savedSnapshot)}>
                {dirty ? 'Save environment' : 'Environment saved'}
              </Button>
              <Button variant="secondary" icon={<Play className="h-4 w-4" />} onClick={useInAnalysis}>
                Use in new analysis
              </Button>
              <span className="text-2xs text-ink-500">Saving stores this configuration in your browser.</span>
            </div>
          </CardBody>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Current saved target" subtitle="Used as the default for new analyses" icon={<Cpu className="h-4 w-4" />} />
            <CardBody>
              {savedEnvironment ? (
                <div className="space-y-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <VendorBadge vendor={savedEnvironment.vendor} />
                      {savedEnvironment.source === 'preset' ? <PresetBadge /> : <Badge tone="border-amber-500/20 bg-amber-500/5 text-amber-200">Manual</Badge>}
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-ink-100">{savedEnvironment.name}</p>
                    <p className="mt-0.5 text-2xs leading-relaxed text-ink-500">{environmentSummary(savedEnvironment)}</p>
                  </div>
                  <div className="space-y-1.5 border-t border-line/60 pt-2.5 text-2xs">
                    <SavedRow label="Vendor" value={VENDOR_LABELS[savedEnvironment.vendor]} />
                    <SavedRow label="Python" value={savedEnvironment.pythonVersion || 'not set'} />
                    <SavedRow label="PyTorch" value={savedEnvironment.torchVersion || 'not set'} />
                    {savedEnvironment.vendor === 'nvidia' ? <SavedRow label="CUDA" value={savedEnvironment.cudaVersion || 'not set'} /> : null}
                    {savedEnvironment.vendor === 'amd' ? <SavedRow label="ROCm" value={savedEnvironment.rocmVersion || 'not set'} /> : null}
                    {savedEnvironment.vendor === 'intel' ? <SavedRow label="XPU" value={savedEnvironment.xpuVersion || 'not set'} /> : null}
                    {savedEnvironment.vendor === 'intel' ? <SavedRow label="oneAPI" value={savedEnvironment.oneApiVersion || 'not set'} /> : null}
                  </div>
                </div>
              ) : (
                <p className="text-xs leading-relaxed text-ink-400">No environment has been saved yet. Configure the form and save it to make it the default target.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Configuration completeness" subtitle={`${completeness}% of required fields present`} icon={<ShieldCheck className="h-4 w-4" />} />
            <CardBody>
              <div className="h-2 overflow-hidden rounded-full bg-base-800">
                <div
                  className={classNames('h-full rounded-full transition-all', completeness >= 80 ? 'bg-emerald-400' : completeness >= 50 ? 'bg-amber-400' : 'bg-red-400')}
                  style={{ width: `${Math.max(3, completeness)}%` }}
                />
              </div>
              <ul className="mt-3 space-y-1.5">
                {required.map((field) => {
                  const value = environment[field.key];
                  const present = typeof value === 'string' && value.trim().length > 0;
                  return (
                    <li key={String(field.key)} className="flex items-center justify-between gap-2 text-2xs">
                      <span className="text-ink-400">{field.label}</span>
                      {present ? (
                        <span className="flex items-center gap-1 text-emerald-300"><CheckCircle2 className="h-3 w-3" /> set</span>
                      ) : (
                        <span className="flex items-center gap-1 text-amber-300"><XCircle className="h-3 w-3" /> missing</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {missing.length > 0 ? (
                <p className="mt-3 border-t border-line/60 pt-2.5 text-2xs leading-relaxed text-ink-500">
                  Missing values are treated as unknowns. They never default to “compatible.”
                </p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Configuration source" icon={<Cpu className="h-4 w-4" />} />
            <CardBody className="space-y-2 text-2xs leading-relaxed text-ink-400">
              <p><span className="font-medium text-ink-200">Example preset</span> — a common configuration shipped with AccelGuard. Not detected, not verified.</p>
              <p><span className="font-medium text-ink-200">Manual entry</span> — values entered by you. The consistency check can catch missing or contradictory fields, but not prove the host matches.</p>
              {savedEnvironment ? (
                <p className="border-t border-line/60 pt-2 text-ink-500">Saved target is stored in this browser and used as the default for new analyses.</p>
              ) : null}
            </CardBody>
          </Card>

          <ButtonLink to="/diagnostics" variant="secondary" className="w-full" icon={<Activity className="h-4 w-4" />}>
            Open environment diagnostics
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}

function SavedRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-ink-500">{label}</span>
      <span className="font-mono text-ink-300">{value}</span>
    </div>
  );
}

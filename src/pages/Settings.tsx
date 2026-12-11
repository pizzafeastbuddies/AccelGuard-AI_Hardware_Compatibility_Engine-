import { useState } from 'react';
import { Database, FlaskConical, KeyRound, RefreshCw, Save, Settings2, ShieldCheck, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import { ENVIRONMENT_PRESETS } from '@shared/presets';
import { ENGINE_VERSION, RULE_ENGINE_VERSION } from '@shared/types';
import { useData } from '../components/providers';
import { useToast } from '../components/Toast';
import { getDefaultPresetId, setDefaultPresetId, clearCurrentEnvironment, getCurrentEnvironment } from '../lib/storage';
import { Badge } from '../components/badges';
import { Button, ButtonLink, Card, CardBody, CardHeader, Field, InlineAlert, PageHeader, Select } from '../components/ui';
import { environmentCompleteness } from '@shared/environment';

export function SettingsPage() {
  const { analyses, health, clearAll, restoreDemo, reload } = useData();
  const { push } = useToast();
  const [presetId, setPresetId] = useState(getDefaultPresetId());
  const [busy, setBusy] = useState<'clear' | 'seed' | 'refresh' | null>(null);
  const demoCount = analyses.filter((analysis) => analysis.isDemo).length;
  const currentEnv = getCurrentEnvironment();

  const savePreset = () => {
    setDefaultPresetId(presetId);
    push({ title: 'Default preset saved', message: 'Used when no saved environment exists.', tone: 'success' });
  };

  const handleClear = async () => {
    if (!window.confirm('Delete all analysis history? This removes every report from the local store. Demonstration data can be restored afterwards.')) return;
    setBusy('clear');
    try {
      await clearAll();
    } finally {
      setBusy(null);
    }
  };

  const handleSeed = async () => {
    if (analyses.length > 0 && !window.confirm('Replace all current analyses with the demonstration dataset? Existing reports will be removed.')) return;
    setBusy('seed');
    try {
      await restoreDemo();
    } finally {
      setBusy(null);
    }
  };

  const handleClearEnvironment = () => {
    if (!currentEnv) return;
    if (!window.confirm('Remove the saved target environment from this browser?')) return;
    clearCurrentEnvironment();
    push({ title: 'Saved environment removed', tone: 'success' });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        description="Engine status, optional AI configuration, local data management, and V1 limitations."
        actions={<Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} loading={busy === 'refresh'} onClick={() => { setBusy('refresh'); void reload().finally(() => setBusy(null)); }}>Refresh status</Button>}
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Rule engine" subtitle="Deterministic compatibility checks" icon={<ShieldCheck className="h-4 w-4" />} actions={<Badge tone="border-emerald-500/25 bg-emerald-500/10 text-emerald-300">Active</Badge>} />
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <InfoTile label="App version" value={ENGINE_VERSION} />
              <InfoTile label="Rule engine" value={RULE_ENGINE_VERSION} />
              <InfoTile label="Storage" value={health?.storage || 'json-file'} />
              <InfoTile label="API" value={health?.ok ? 'Connected' : 'Unavailable'} />
            </div>
            <div className="border-t border-line/60 pt-3">
              <p className="text-2xs font-semibold uppercase tracking-wider text-ink-500">Checks included</p>
              <ul className="mt-1.5 grid gap-1 text-2xs text-ink-400 sm:grid-cols-2">
                <li>Framework build alignment</li>
                <li>CUDA / ROCm / XPU dependencies</li>
                <li>Triton and custom kernels</li>
                <li>Driver and runtime gaps</li>
                <li>Python / PyTorch version windows</li>
                <li>Optional optimization removal</li>
              </ul>
            </div>
            <p className="text-2xs leading-relaxed text-ink-500">
              The engine never executes project code. Unknown or missing information is reported as “Needs verification” rather than assumed compatible.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Optional AI explanations"
            subtitle="Narrative summaries on top of the deterministic report"
            icon={<Sparkles className="h-4 w-4" />}
            actions={health?.llmConfigured ? <Badge tone="border-violet-500/25 bg-violet-500/10 text-violet-300">Configured</Badge> : <Badge>Not configured</Badge>}
          />
          <CardBody className="space-y-3">
            {health?.llmConfigured ? (
              <InlineAlert tone="success" title="AI explanations enabled">
                Reports can generate an optional narrative summary using {health.llmModel || 'the configured model'}. The LLM cannot change findings, verdicts, or risk scores.
              </InlineAlert>
            ) : (
              <InlineAlert tone="info" title="Rule-based engine only">
                AccelGuard works fully without an API key. To enable optional explanations, set <code className="font-mono text-ink-200">OPENAI_API_KEY</code> on the server and restart it. Keys are never sent to or stored in the browser.
              </InlineAlert>
            )}
            <div className="rounded-lg border border-line/70 bg-base-950/50 p-3">
              <p className="mb-1.5 flex items-center gap-1.5 text-2xs font-semibold text-ink-300"><KeyRound className="h-3.5 w-3.5" /> Server environment (optional)</p>
              <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-2xs leading-relaxed text-ink-400">{`# .env or shell environment
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini
# OPENAI_BASE_URL=https://api.openai.com/v1`}</pre>
            </div>
            <p className="text-2xs leading-relaxed text-ink-500">
              AI output is explanatory only. Evidence-based compatibility checks always come from the rule engine.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Data & storage" subtitle="Local JSON store on the AccelGuard server" icon={<Database className="h-4 w-4" />} actions={<Badge>{analyses.length} report{analyses.length === 1 ? '' : 's'}</Badge>} />
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <InfoTile label="Total analyses" value={String(analyses.length)} />
              <InfoTile label="Demo records" value={String(demoCount)} />
            </div>
            <p className="text-2xs leading-relaxed text-ink-500">
              History is stored in <code className="font-mono text-ink-300">data/accelguard.json</code> on the server. The saved target environment is stored in this browser only.
            </p>
            <div className="flex flex-wrap gap-2 border-t border-line/60 pt-3">
              <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} loading={busy === 'clear'} onClick={() => void handleClear()}>
                Clear all reports
              </Button>
              <Button variant="secondary" icon={<FlaskConical className="h-4 w-4" />} loading={busy === 'seed'} onClick={() => void handleSeed()}>
                Restore demo data
              </Button>
              <Button variant="ghost" onClick={handleClearEnvironment} disabled={!currentEnv}>
                Clear saved environment
              </Button>
            </div>
            {currentEnv ? (
              <p className="text-2xs text-ink-500">
                Saved environment: {currentEnv.name} · {environmentCompleteness(currentEnv)}% complete
              </p>
            ) : (
              <p className="text-2xs text-ink-500">No target environment saved in this browser.</p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Preferences" subtitle="Defaults for new analyses" icon={<Settings2 className="h-4 w-4" />} />
          <CardBody className="space-y-3">
            <Field label="Default example preset" htmlFor="default-preset" hint="Used only when no saved environment exists. A saved Environment configuration takes priority.">
              <Select id="default-preset" value={presetId} onChange={(event) => setPresetId(event.target.value)}>
                {ENVIRONMENT_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>{preset.label} — {preset.description}</option>
                ))}
              </Select>
            </Field>
            <Button variant="primary" icon={<Save className="h-4 w-4" />} onClick={savePreset}>
              Save preference
            </Button>
            <div className="border-t border-line/60 pt-3">
              <p className="text-2xs font-semibold uppercase tracking-wider text-ink-500">Interface</p>
              <p className="mt-1 text-2xs leading-relaxed text-ink-400">
                Dark-first developer interface. Report printing automatically switches to a light, print-friendly layout. Layout is responsive for desktop and mobile.
              </p>
            </div>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="About AccelGuard V1" subtitle="Understand first. Predict before execution. Mitigate selectively. Verify afterward." icon={<TriangleAlert className="h-4 w-4" />} />
          <CardBody>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <p className="text-xs leading-relaxed text-ink-300">
                  AccelGuard is a cross-hardware AI compatibility and predictive fault-mitigation tool. It profiles declared dependencies, compares them with a target environment using deterministic rules, estimates execution risk, and proposes mitigations.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <ButtonLink to="/analysis/new" variant="primary" size="sm">Run an analysis</ButtonLink>
                  <ButtonLink to="/diagnostics" variant="secondary" size="sm">Environment diagnostics</ButtonLink>
                </div>
              </div>
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                <p className="text-2xs font-semibold uppercase tracking-wider text-amber-200">V1 limitations</p>
                <ul className="mt-1.5 space-y-1 text-2xs leading-relaxed text-ink-400">
                  <li>• Rule-based predictions only; no code execution or benchmarking.</li>
                  <li>• GitHub inspection reads manifest files and tree metadata, not source semantics.</li>
                  <li>• No automatic source migration, kernel translation, or repair.</li>
                  <li>• Environment values are user-provided; browser hardware detection is not claimed.</li>
                  <li>• The catalog is intentionally small and not a complete GPU/framework matrix.</li>
                  <li>• No enterprise user management, agents, or benchmarking infrastructure.</li>
                </ul>
              </div>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line/60 bg-base-950/40 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">{label}</p>
      <p className="mt-0.5 truncate font-mono text-xs text-ink-200">{value}</p>
    </div>
  );
}

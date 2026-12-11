import type { TargetEnvironment, Vendor } from '@shared/types';
import { ENVIRONMENT_PRESETS, VENDOR_LABELS } from '@shared/presets';
import { environmentCompleteness, missingEnvFields } from '@shared/environment';
import { Cpu, Server } from 'lucide-react';
import { Field, Input, Segmented } from './ui';
import { Badge, VendorBadge } from './badges';
import { classNames } from '../lib/utils';

export function EnvironmentForm({
  value,
  onChange,
  showPresets = true,
  compactPresets = false,
}: {
  value: TargetEnvironment;
  onChange: (environment: TargetEnvironment) => void;
  showPresets?: boolean;
  compactPresets?: boolean;
}) {
  const completeness = environmentCompleteness(value);
  const missing = missingEnvFields(value);

  const update = (patch: Partial<TargetEnvironment>) => {
    onChange({ ...value, ...patch, source: 'manual', presetId: undefined });
  };

  const changeVendor = (vendor: Vendor) => {
    const next: TargetEnvironment = { ...value, vendor, source: 'manual', presetId: undefined };
    if (vendor !== 'nvidia') next.cudaVersion = '';
    if (vendor !== 'amd') next.rocmVersion = '';
    if (vendor !== 'intel') {
      next.xpuVersion = '';
      next.oneApiVersion = '';
    }
    if (vendor === 'cpu') {
      next.driverVersion = '';
      next.gpuModel = 'None (CPU execution)';
    } else if (value.gpuModel === 'None (CPU execution)') {
      next.gpuModel = '';
    }
    if (!next.name) next.name = `${VENDOR_LABELS[vendor]} environment`;
    onChange(next);
  };

  return (
    <div className="space-y-5">
      {showPresets ? (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-ink-200">Example environments</p>
              <p className="mt-0.5 text-2xs text-ink-500">Presets are illustrative configurations, not hardware detections.</p>
            </div>
            <Badge tone="border-cyan-500/20 bg-cyan-500/5 text-cyan-300">Examples</Badge>
          </div>
          <div className={classNames('grid gap-2', compactPresets ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-2 xl:grid-cols-4')}>
            {ENVIRONMENT_PRESETS.map((preset) => {
              const selected = value.source === 'preset' && value.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onChange({ ...preset.environment })}
                  className={classNames(
                    'group rounded-lg border px-3 py-2.5 text-left transition-colors',
                    selected
                      ? 'border-accent-blue/45 bg-accent-blue/5'
                      : 'border-line/70 bg-base-950/30 hover:border-base-700 hover:bg-base-850/50',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <VendorBadge vendor={preset.vendor} />
                    <span className={classNames('h-1.5 w-1.5 rounded-full', selected ? 'bg-accent-blue' : 'bg-base-700')} />
                  </div>
                  <p className="mt-1.5 truncate text-xs font-medium text-ink-200">{preset.label}</p>
                  <p className="mt-0.5 line-clamp-2 text-2xs leading-relaxed text-ink-500">{preset.description}</p>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="rounded-lg border border-line/70 bg-base-950/30 p-4">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-ink-500" />
            <p className="text-xs font-semibold text-ink-200">Target configuration</p>
            {value.source === 'preset' ? (
              <Badge tone="border-cyan-500/20 bg-cyan-500/5 text-cyan-300">Example preset</Badge>
            ) : (
              <Badge tone="border-amber-500/20 bg-amber-500/5 text-amber-200">Manual · unverified</Badge>
            )}
          </div>
          <div className="flex items-center gap-2 text-2xs text-ink-500">
            <span className="font-mono tabular-nums">{completeness}% complete</span>
            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-base-800">
              <div
                className={classNames('h-full rounded-full', completeness >= 80 ? 'bg-emerald-400' : completeness >= 50 ? 'bg-amber-400' : 'bg-red-400')}
                style={{ width: `${Math.max(3, completeness)}%` }}
              />
            </div>
          </div>
        </div>

        <div className="mb-4">
          <span className="label">GPU vendor</span>
          <Segmented<Vendor>
            value={value.vendor}
            onChange={changeVendor}
            options={(Object.keys(VENDOR_LABELS) as Vendor[]).map((vendor) => ({
              value: vendor,
              label: VENDOR_LABELS[vendor],
            }))}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Environment label" htmlFor="env-name" className="sm:col-span-2 xl:col-span-3">
            <Input
              id="env-name"
              value={value.name}
              onChange={(event) => update({ name: event.target.value })}
              placeholder="e.g. Lab workstation · RTX 4090"
            />
          </Field>
          <Field label={value.vendor === 'cpu' ? 'Execution device' : 'GPU model'} htmlFor="env-gpu">
            <Input
              id="env-gpu"
              value={value.gpuModel ?? ''}
              onChange={(event) => update({ gpuModel: event.target.value })}
              placeholder={value.vendor === 'cpu' ? 'None (CPU execution)' : 'e.g. NVIDIA A100 80GB'}
            />
          </Field>
          <Field label="Operating system" htmlFor="env-os">
            <Input
              id="env-os"
              value={value.os ?? ''}
              onChange={(event) => update({ os: event.target.value })}
              placeholder="e.g. Ubuntu 22.04 LTS"
            />
          </Field>
          <Field label="GPU driver version" htmlFor="env-driver" hint="User-provided. Not detected by the browser.">
            <Input
              id="env-driver"
              value={value.driverVersion ?? ''}
              onChange={(event) => update({ driverVersion: event.target.value })}
              placeholder={value.vendor === 'cpu' ? 'Not applicable' : 'e.g. 550.54.14'}
              disabled={value.vendor === 'cpu'}
            />
          </Field>
          <Field label="Python version" htmlFor="env-python">
            <Input
              id="env-python"
              value={value.pythonVersion ?? ''}
              onChange={(event) => update({ pythonVersion: event.target.value })}
              placeholder="e.g. 3.11"
            />
          </Field>
          <Field label="PyTorch version" htmlFor="env-torch" hint="Include the build tag when known, e.g. 2.5.1+xpu.">
            <Input
              id="env-torch"
              value={value.torchVersion ?? ''}
              onChange={(event) => update({ torchVersion: event.target.value })}
              placeholder="e.g. 2.4.1"
            />
          </Field>
          {value.vendor === 'nvidia' ? (
            <Field label="CUDA version" htmlFor="env-cuda">
              <Input
                id="env-cuda"
                value={value.cudaVersion ?? ''}
                onChange={(event) => update({ cudaVersion: event.target.value })}
                placeholder="e.g. 12.4"
              />
            </Field>
          ) : null}
          {value.vendor === 'amd' ? (
            <Field label="ROCm version" htmlFor="env-rocm">
              <Input
                id="env-rocm"
                value={value.rocmVersion ?? ''}
                onChange={(event) => update({ rocmVersion: event.target.value })}
                placeholder="e.g. 6.1.2"
              />
            </Field>
          ) : null}
          {value.vendor === 'intel' ? (
            <>
              <Field label="Intel XPU version" htmlFor="env-xpu">
                <Input
                  id="env-xpu"
                  value={value.xpuVersion ?? ''}
                  onChange={(event) => update({ xpuVersion: event.target.value })}
                  placeholder="e.g. 2025.0.1"
                />
              </Field>
              <Field label="oneAPI version" htmlFor="env-oneapi">
                <Input
                  id="env-oneapi"
                  value={value.oneApiVersion ?? ''}
                  onChange={(event) => update({ oneApiVersion: event.target.value })}
                  placeholder="e.g. 2025.0"
                />
              </Field>
            </>
          ) : null}
        </div>

        {missing.length > 0 ? (
          <p className="mt-3 text-2xs leading-relaxed text-ink-500">
            <Cpu className="mr-1 inline h-3 w-3" />
            Missing: {missing.map((field) => field.label).join(', ')}. Missing values are reported as unknowns, not assumed compatible.
          </p>
        ) : null}
      </div>
    </div>
  );
}

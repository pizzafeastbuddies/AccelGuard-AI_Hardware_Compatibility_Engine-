import type { Confidence, FindingStatus, Severity, Vendor, Verdict } from '@shared/types';
import { CONFIDENCE_LABELS, SEVERITY_LABELS, VERDICT_LABELS } from '@shared/report';
import { VENDOR_LABELS } from '@shared/presets';
import { classNames } from '../lib/utils';

export const severityStyles: Record<Severity, string> = {
  critical: 'border-red-500/30 bg-red-500/10 text-red-300',
  high: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  medium: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
  low: 'border-sky-400/30 bg-sky-400/10 text-sky-200',
  info: 'border-slate-500/30 bg-slate-500/10 text-slate-300',
};

export const severityDot: Record<Severity, string> = {
  critical: 'bg-red-400',
  high: 'bg-orange-400',
  medium: 'bg-amber-300',
  low: 'bg-sky-300',
  info: 'bg-slate-400',
};

const verdictStyles: Record<Verdict, string> = {
  'likely-compatible': 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  'compatible-with-changes': 'border-amber-500/30 bg-amber-500/10 text-amber-200',
  'high-risk': 'border-red-500/30 bg-red-500/10 text-red-300',
  'insufficient-information': 'border-violet-500/30 bg-violet-500/10 text-violet-300',
};

const verdictDot: Record<Verdict, string> = {
  'likely-compatible': 'bg-emerald-400',
  'compatible-with-changes': 'bg-amber-300',
  'high-risk': 'bg-red-400',
  'insufficient-information': 'bg-violet-400',
};

const vendorStyles: Record<Vendor, string> = {
  nvidia: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
  amd: 'border-red-500/25 bg-red-500/10 text-red-300',
  intel: 'border-cyan-500/25 bg-cyan-500/10 text-cyan-300',
  cpu: 'border-slate-500/25 bg-slate-500/10 text-slate-300',
};

export function Badge({ children, className, tone }: { children: React.ReactNode; className?: string; tone?: string }) {
  return (
    <span
      className={classNames(
        'inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-2xs font-medium leading-4',
        tone ?? 'border-line bg-base-850 text-ink-300',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function SeverityBadge({ severity, compact = false }: { severity: Severity; compact?: boolean }) {
  return (
    <Badge tone={severityStyles[severity]}>
      <span className={classNames('h-1.5 w-1.5 rounded-full', severityDot[severity])} />
      {compact ? SEVERITY_LABELS[severity].slice(0, 4) : SEVERITY_LABELS[severity]}
    </Badge>
  );
}

export function VerdictBadge({ verdict, className }: { verdict: Verdict; className?: string }) {
  return (
    <Badge tone={verdictStyles[verdict]} className={className}>
      <span className={classNames('h-1.5 w-1.5 rounded-full', verdictDot[verdict])} />
      {VERDICT_LABELS[verdict]}
    </Badge>
  );
}

export function VendorBadge({ vendor }: { vendor: Vendor }) {
  return <Badge tone={vendorStyles[vendor]}>{VENDOR_LABELS[vendor]}</Badge>;
}

export function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  const tone =
    confidence === 'high'
      ? 'border-emerald-500/20 bg-emerald-500/5 text-emerald-300'
      : confidence === 'medium'
        ? 'border-amber-500/20 bg-amber-500/5 text-amber-200'
        : confidence === 'low'
          ? 'border-orange-500/20 bg-orange-500/5 text-orange-200'
          : 'border-violet-500/20 bg-violet-500/5 text-violet-300';
  return <Badge tone={tone}>{CONFIDENCE_LABELS[confidence]}</Badge>;
}

export function StatusBadge({ status }: { status: FindingStatus }) {
  const map = {
    issue: { label: 'Issue', tone: 'border-red-500/20 bg-red-500/5 text-red-300' },
    unknown: { label: 'Needs verification', tone: 'border-amber-500/20 bg-amber-500/5 text-amber-200' },
    pass: { label: 'Signal', tone: 'border-emerald-500/20 bg-emerald-500/5 text-emerald-300' },
  } as const;
  return <Badge tone={map[status].tone}>{map[status].label}</Badge>;
}

export function DemoBadge() {
  return <Badge tone="border-violet-500/25 bg-violet-500/10 text-violet-300">Demo data</Badge>;
}

export function PresetBadge() {
  return <Badge tone="border-cyan-500/20 bg-cyan-500/5 text-cyan-300">Example preset · not detected</Badge>;
}

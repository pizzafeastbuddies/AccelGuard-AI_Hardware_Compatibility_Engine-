import type { FindingStats, RiskScores, Verdict } from '@shared/types';
import { VERDICT_LABELS } from '@shared/report';
import { classNames } from '../lib/utils';

export function riskColor(score: number): string {
  if (score >= 60) return '#f87171';
  if (score >= 30) return '#fbbf24';
  if (score >= 15) return '#fb923c';
  return '#34d399';
}

export function riskTrack(score: number): string {
  if (score >= 60) return 'bg-red-400';
  if (score >= 30) return 'bg-amber-400';
  if (score >= 15) return 'bg-orange-400';
  return 'bg-emerald-400';
}

export function RiskGauge({ score, label, size = 132 }: { score: number; label?: string; size?: number }) {
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const dash = (clamped / 100) * circumference;
  return (
    <div className="flex flex-col items-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
          <circle cx="60" cy="60" r={radius} fill="none" stroke="#1b2330" strokeWidth="9" />
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke={riskColor(clamped)}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circumference}`}
            className="transition-all duration-500"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold tabular-nums text-ink-100">{clamped}</span>
          <span className="text-2xs uppercase tracking-wider text-ink-500">/ 100</span>
        </div>
      </div>
      {label ? <p className="mt-1 text-2xs font-medium uppercase tracking-wider text-ink-500">{label}</p> : null}
    </div>
  );
}

export function RiskBar({ label, score, hint }: { label: string; score: number; hint?: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-ink-300">{label}</span>
        <span className="font-mono text-xs tabular-nums text-ink-400">{score}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-base-800">
        <div
          className={classNames('h-full rounded-full transition-all duration-500', riskTrack(score))}
          style={{ width: `${Math.max(2, Math.min(100, score))}%` }}
        />
      </div>
      {hint ? <p className="mt-1 text-2xs text-ink-500">{hint}</p> : null}
    </div>
  );
}

export function RiskOverview({ risks, compact = false }: { risks: RiskScores; compact?: boolean }) {
  return (
    <div className={classNames('grid gap-4', compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2')}>
      <RiskBar label="Dependency risk" score={risks.dependency} />
      <RiskBar label="Hardware backend risk" score={risks.hardware} />
      <RiskBar label="Runtime risk" score={risks.runtime} />
      <RiskBar label="Custom kernel risk" score={risks.customKernel} />
    </div>
  );
}

const verdictColors: Record<Verdict, string> = {
  'likely-compatible': '#34d399',
  'compatible-with-changes': '#fbbf24',
  'high-risk': '#f87171',
  'insufficient-information': '#a78bfa',
};

export function CompatibilityDonut({ counts, total }: { counts: Record<Verdict, number>; total: number }) {
  const entries = (Object.keys(counts) as Verdict[]).filter((verdict) => counts[verdict] > 0);
  let cursor = 0;
  const segments: string[] = [];
  for (const verdict of entries) {
    const start = (cursor / Math.max(total, 1)) * 100;
    cursor += counts[verdict];
    const end = (cursor / Math.max(total, 1)) * 100;
    segments.push(`${verdictColors[verdict]} ${start}% ${end}%`);
  }
  const background = total > 0 ? `conic-gradient(${segments.join(', ')})` : 'conic-gradient(#1b2330 0% 100%)';
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative h-32 w-32 shrink-0 rounded-full" style={{ background }}>
        <div className="absolute inset-[13px] flex flex-col items-center justify-center rounded-full bg-base-900">
          <span className="text-2xl font-semibold tabular-nums text-ink-100">{total}</span>
          <span className="text-2xs uppercase tracking-wider text-ink-500">analyses</span>
        </div>
      </div>
      <div className="w-full space-y-2">
        {(Object.keys(counts) as Verdict[]).map((verdict) => (
          <div key={verdict} className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: verdictColors[verdict] }} />
              <span className="truncate text-xs text-ink-300">{VERDICT_LABELS[verdict]}</span>
            </div>
            <span className="font-mono text-xs tabular-nums text-ink-400">{counts[verdict]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SeverityStrip({ stats }: { stats: FindingStats }) {
  const items: Array<{ key: keyof FindingStats; label: string; color: string }> = [
    { key: 'critical', label: 'Critical', color: 'bg-red-400' },
    { key: 'high', label: 'High', color: 'bg-orange-400' },
    { key: 'medium', label: 'Medium', color: 'bg-amber-300' },
    { key: 'low', label: 'Low', color: 'bg-sky-300' },
    { key: 'info', label: 'Info', color: 'bg-slate-400' },
  ];
  const total = items.reduce((sum, item) => sum + (stats[item.key] as number), 0) || 1;
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-base-800">
        {items.map((item) => {
          const value = stats[item.key] as number;
          if (value === 0) return null;
          return <div key={item.key} className={item.color} style={{ width: `${(value / total) * 100}%` }} title={`${item.label}: ${value}`} />;
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {items.map((item) => (
          <span key={item.key} className="inline-flex items-center gap-1 text-2xs text-ink-500">
            <span className={classNames('h-1.5 w-1.5 rounded-full', item.color)} />
            {item.label} {stats[item.key] as number}
          </span>
        ))}
      </div>
    </div>
  );
}

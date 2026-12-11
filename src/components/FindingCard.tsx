import { useState } from 'react';
import type { Finding } from '@shared/types';
import { CATEGORY_LABELS, STRATEGY_LABELS } from '@shared/report';
import { CheckCircle2, ChevronDown, Wrench } from 'lucide-react';
import { Badge, ConfidenceBadge, SeverityBadge, StatusBadge } from './badges';
import { classNames } from '../lib/utils';

export function FindingCard({ finding, defaultOpen = false }: { finding: Finding; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-lg border border-line/70 bg-base-950/25">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors hover:bg-base-850/50"
        aria-expanded={open}
      >
        <div className="mt-0.5 shrink-0">
          <SeverityBadge severity={finding.severity} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium leading-snug text-ink-100">{finding.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-ink-500">
            <span className="font-mono">{finding.id}</span>
            <span className="text-ink-500">·</span>
            <span className="truncate">{finding.component}</span>
            <span className="text-ink-500">·</span>
            <span>{CATEGORY_LABELS[finding.category]}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <ConfidenceBadge confidence={finding.confidence} />
            <StatusBadge status={finding.status} />
            {finding.mitigation ? (
              <Badge tone="border-line bg-base-850 text-ink-400">
                <Wrench className="h-3 w-3" /> Mitigation available
              </Badge>
            ) : null}
          </div>
        </div>
        <ChevronDown className={classNames('mt-1 h-4 w-4 shrink-0 text-ink-500 transition-transform', open && 'rotate-180')} />
      </button>

      {open ? (
        <div className="border-t border-line/60 px-3.5 py-3.5">
          <p className="text-xs leading-relaxed text-ink-300">{finding.explanation}</p>

          {finding.evidence.length > 0 ? (
            <div className="mt-3">
              <p className="text-2xs font-semibold uppercase tracking-wider text-ink-500">Evidence / detection basis</p>
              <ul className="mt-1.5 space-y-1">
                {finding.evidence.map((item, index) => (
                  <li key={index} className="flex gap-2 text-2xs leading-relaxed text-ink-400">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-ink-600" />
                    <span className="break-words font-mono text-[11px]">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="mt-3 rounded-md border border-accent-blue/20 bg-accent-blue/5 px-3 py-2">
            <p className="text-2xs font-semibold uppercase tracking-wider text-accent-blue/80">Recommended next step</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-300">{finding.nextStep}</p>
          </div>

          {finding.mitigation ? (
            <div className="mt-3 rounded-lg border border-line/70 bg-base-900/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wrench className="h-3.5 w-3.5 text-accent-violet" />
                  <p className="text-xs font-semibold text-ink-200">{STRATEGY_LABELS[finding.mitigation.strategy] || finding.mitigation.strategy}</p>
                </div>
                <Badge tone="border-slate-500/25 bg-slate-500/10 text-slate-300">Not applied</Badge>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-300">{finding.mitigation.summary}</p>
              <ol className="mt-2.5 space-y-1.5">
                {finding.mitigation.steps.map((step, index) => (
                  <li key={index} className="flex gap-2 text-2xs leading-relaxed text-ink-400">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-line bg-base-850 font-mono text-[9px] text-ink-400">
                      {index + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
              <div className="mt-3 grid gap-2 border-t border-line/60 pt-2.5 sm:grid-cols-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">Impact</p>
                  <p className="mt-0.5 text-2xs leading-relaxed text-ink-400">{finding.mitigation.impact}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">Trade-off</p>
                  <p className="mt-0.5 text-2xs leading-relaxed text-ink-400">{finding.mitigation.tradeoff}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">Effort</p>
                  <p className="mt-0.5 flex items-center gap-1 text-2xs capitalize text-ink-400">
                    <CheckCircle2 className="h-3 w-3" /> {finding.mitigation.effort}
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          <p className="mt-3 font-mono text-[10px] text-ink-500">rule: {finding.ruleId}</p>
        </div>
      ) : null}
    </div>
  );
}

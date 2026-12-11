import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, Info, Loader2, XCircle } from 'lucide-react';
import { classNames } from '../lib/utils';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle';
type ButtonSize = 'sm' | 'md' | 'lg';

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-accent-blue text-white shadow-[0_6px_20px_-10px_rgba(79,140,255,0.9)] hover:bg-[#659aff] active:bg-[#3f7ef0] border border-transparent',
  secondary:
    'border border-line bg-base-800/80 text-ink-100 hover:border-base-700 hover:bg-base-750 active:bg-base-700',
  ghost: 'border border-transparent text-ink-300 hover:bg-base-800/70 hover:text-ink-100',
  danger:
    'border border-red-500/25 bg-red-500/10 text-red-300 hover:border-red-500/40 hover:bg-red-500/15 hover:text-red-200',
  subtle: 'border border-line/70 bg-base-850/60 text-ink-200 hover:bg-base-800 hover:text-ink-100',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 rounded-md px-2.5 text-xs',
  md: 'h-9 gap-2 rounded-lg px-3.5 text-sm',
  lg: 'h-10 gap-2 rounded-lg px-4 text-sm',
};

export function buttonClasses(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', extra?: string): string {
  return classNames(
    'inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
    buttonVariants[variant],
    buttonSizes[size],
    extra,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading = false, icon, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      className={buttonClasses(variant, size, className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function ButtonLink({
  variant = 'secondary',
  size = 'md',
  icon,
  className,
  children,
  ...rest
}: LinkProps & { variant?: ButtonVariant; size?: ButtonSize; icon?: ReactNode }) {
  return (
    <Link className={buttonClasses(variant, size, className)} {...rest}>
      {icon}
      {children}
    </Link>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={classNames('panel', className)}>{children}</div>;
}

export function CardHeader({
  title,
  subtitle,
  icon,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={classNames('flex flex-col gap-3 border-b border-line/60 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between', className)}>
      <div className="flex min-w-0 items-start gap-2.5">
        {icon ? <div className="mt-0.5 text-ink-400">{icon}</div> : null}
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-ink-100">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-xs leading-relaxed text-ink-400">{subtitle}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={classNames('p-4', className)}>{children}</div>;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={classNames('mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between', className)}>
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-1.5 text-2xs font-semibold uppercase tracking-[0.16em] text-accent-cyan/80">{eyebrow}</p>
        ) : null}
        <h1 className="text-balance text-xl font-semibold tracking-tight text-ink-100 sm:text-2xl">{title}</h1>
        {description ? <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-ink-400">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="label" htmlFor={htmlFor}>
        {label}
        {required ? <span className="ml-1 text-accent-red">*</span> : null}
      </label>
      {children}
      {error ? <p className="mt-1.5 text-xs text-accent-red">{error}</p> : hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={classNames('input', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...rest },
  ref,
) {
  return <textarea ref={ref} className={classNames('input min-h-[92px] resize-y leading-relaxed', className)} {...rest} />;
});

export function Select({
  className,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  return (
    <div className="relative">
      <select className={classNames('input appearance-none', className)} {...rest}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-500" />
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={classNames(
        'flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
        checked ? 'border-accent-blue/35 bg-accent-blue/5' : 'border-line/70 bg-base-950/30 hover:border-base-700',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      <span
        className={classNames(
          'mt-0.5 inline-flex h-4 w-7 shrink-0 items-center rounded-full border p-0.5 transition-colors',
          checked ? 'border-accent-blue/50 bg-accent-blue/30' : 'border-line bg-base-800',
        )}
      >
        <span
          className={classNames(
            'h-3 w-3 rounded-full transition-transform',
            checked ? 'translate-x-2.5 bg-accent-blue' : 'translate-x-0 bg-ink-500',
          )}
        />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-ink-200">{label}</span>
        {description ? <span className="mt-0.5 block text-2xs leading-relaxed text-ink-500">{description}</span> : null}
      </span>
    </button>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  className,
}: {
  options: Array<{ value: T; label: ReactNode; icon?: ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div className={classNames('inline-flex rounded-lg border border-line bg-base-950/50 p-0.5', className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={classNames(
            'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors',
            size === 'sm' ? 'px-2.5 py-1 text-2xs' : 'px-3 py-1.5 text-xs',
            value === option.value
              ? 'bg-base-750 text-ink-100 shadow-sm'
              : 'text-ink-400 hover:text-ink-200',
          )}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function InlineAlert({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const styles = {
    info: 'border-accent-blue/25 bg-accent-blue/5 text-ink-200',
    success: 'border-emerald-500/25 bg-emerald-500/5 text-ink-200',
    warning: 'border-amber-500/25 bg-amber-500/5 text-ink-200',
    danger: 'border-red-500/25 bg-red-500/5 text-ink-200',
  } as const;
  const icons = {
    info: <Info className="h-4 w-4 text-accent-blue" />,
    success: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
    warning: <AlertTriangle className="h-4 w-4 text-amber-400" />,
    danger: <XCircle className="h-4 w-4 text-red-400" />,
  } as const;
  return (
    <div className={classNames('flex flex-col gap-2 rounded-lg border px-3.5 py-3 sm:flex-row sm:items-start', styles[tone], className)}>
      <div className="mt-0.5 shrink-0">{icons[tone]}</div>
      <div className="min-w-0 flex-1 text-xs leading-relaxed">
        {title ? <p className="font-semibold text-ink-100">{title}</p> : null}
        {children ? <div className={title ? 'mt-1 text-ink-300' : 'text-ink-300'}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={classNames('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      {icon ? (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-base-850 text-ink-400">
          {icon}
        </div>
      ) : null}
      <h3 className="text-sm font-semibold text-ink-100">{title}</h3>
      {description ? <p className="mt-1.5 max-w-md text-xs leading-relaxed text-ink-400">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={classNames('h-4 w-4 animate-spin text-ink-400', className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={classNames('animate-pulse rounded-md bg-base-800/80', className)} />;
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'info';
}) {
  const tones = {
    neutral: 'text-ink-300 border-line bg-base-850',
    good: 'text-emerald-300 border-emerald-500/25 bg-emerald-500/5',
    warn: 'text-amber-300 border-amber-500/25 bg-amber-500/5',
    bad: 'text-red-300 border-red-500/25 bg-red-500/5',
    info: 'text-accent-cyan border-cyan-500/25 bg-cyan-500/5',
  } as const;
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-2xs font-semibold uppercase tracking-wider text-ink-500">{label}</p>
        {icon ? <div className={classNames('flex h-8 w-8 items-center justify-center rounded-lg border', tones[tone])}>{icon}</div> : null}
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-ink-100">{value}</p>
      {hint ? <p className="mt-1 text-xs leading-relaxed text-ink-400">{hint}</p> : null}
    </Card>
  );
}

export function SectionHeading({ index, title, description, actions }: { index?: string; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink-100">
          {index ? (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-base-850 px-1 font-mono text-2xs text-ink-400">
              {index}
            </span>
          ) : null}
          {title}
        </h2>
        {description ? <p className="mt-1 text-xs leading-relaxed text-ink-400">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

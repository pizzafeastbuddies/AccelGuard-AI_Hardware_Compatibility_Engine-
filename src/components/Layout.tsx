import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  Cpu,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Menu,
  Plus,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useData } from './providers';
import { useCurrentEnvironment } from '../lib/storage';
import { classNames } from '../lib/utils';
import { ButtonLink } from './ui';

const navSections = [
  {
    label: 'Workspace',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/analysis/new', label: 'New Analysis', icon: Plus },
    ],
  },
  {
    label: 'Compatibility',
    items: [
      { to: '/projects', label: 'Projects', icon: FolderKanban },
      { to: '/environment', label: 'Environment', icon: Cpu },
      { to: '/diagnostics', label: 'Diagnostics', icon: Activity },
    ],
  },
  {
    label: 'Output',
    items: [{ to: '/reports', label: 'Reports', icon: FileText }],
  },
];

const pageNames: Array<{ match: (path: string) => boolean; label: string }> = [
  { match: (path) => path === '/', label: 'Dashboard' },
  { match: (path) => path.startsWith('/analysis/new'), label: 'New Analysis' },
  { match: (path) => path.startsWith('/projects'), label: 'Projects' },
  { match: (path) => path.startsWith('/environment'), label: 'Environment' },
  { match: (path) => path.startsWith('/diagnostics'), label: 'Diagnostics' },
  { match: (path) => path.startsWith('/reports/'), label: 'Compatibility Report' },
  { match: (path) => path.startsWith('/reports'), label: 'Reports' },
  { match: (path) => path.startsWith('/settings'), label: 'Settings' },
];

function Brand() {
  return (
    <Link to="/" className="group flex items-center gap-2.5 px-1">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/25 bg-gradient-to-b from-cyan-500/15 to-accent-blue/10 text-accent-cyan">
        <ShieldCheck className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-2">
          <span className="text-sm font-semibold tracking-tight text-ink-100">AccelGuard</span>
          <span className="rounded border border-line bg-base-850 px-1 py-px font-mono text-[9px] uppercase tracking-wider text-ink-500">v0.1</span>
        </span>
        <span className="block text-[10px] leading-tight text-ink-500">Cross-hardware AI compatibility</span>
      </span>
    </Link>
  );
}

function NavContent({ onNavigate }: { onNavigate?: () => void }) {
  const { health } = useData();
  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pb-5 pt-4">
        <Brand />
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {navSections.map((section) => (
          <div key={section.label}>
            <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-500">{section.label}</p>
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      classNames(
                        'group flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors',
                        isActive
                          ? 'bg-base-800/90 text-ink-100 shadow-[inset_2px_0_0_#4f8cff]'
                          : 'text-ink-400 hover:bg-base-850/70 hover:text-ink-200',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon className={classNames('h-4 w-4', isActive ? 'text-accent-blue' : 'text-ink-500 group-hover:text-ink-300')} />
                        {item.label}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="space-y-3 border-t border-line/60 px-3 py-3">
        <NavLink
          to="/settings"
          onClick={onNavigate}
          className={({ isActive }) =>
            classNames(
              'group flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors',
              isActive ? 'bg-base-800/90 text-ink-100' : 'text-ink-400 hover:bg-base-850/70 hover:text-ink-200',
            )
          }
        >
          <Settings className="h-4 w-4 text-ink-500 group-hover:text-ink-300" />
          Settings
        </NavLink>
        <div className="rounded-lg border border-line/60 bg-base-950/40 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <span className={classNames('h-1.5 w-1.5 rounded-full', health?.ok ? 'bg-emerald-400' : 'bg-red-400')} />
            <span className="text-2xs font-medium text-ink-300">{health?.ok ? 'Rule engine active' : 'API unavailable'}</span>
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-ink-500">
            {health?.llmConfigured ? `AI explanations enabled · ${health.llmModel}` : 'Deterministic checks · no LLM key required'}
          </p>
        </div>
      </div>
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const environment = useCurrentEnvironment();
  const pageName = pageNames.find((entry) => entry.match(location.pathname))?.label ?? 'Workspace';

  useEffect(() => {
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname]);

  return (
    <div className="min-h-screen">
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[248px] border-r border-line/70 bg-base-950/80 backdrop-blur lg:block">
        <NavContent />
      </aside>

      {mobileOpen ? (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-[272px] border-r border-line bg-base-950 shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-md p-1 text-ink-400 hover:bg-base-800 hover:text-ink-100"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
            <NavContent onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[248px] print:pl-0">
        <header className="no-print sticky top-0 z-20 border-b border-line/60 bg-base-950/75 backdrop-blur-md">
          <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-md border border-line bg-base-850 p-1.5 text-ink-300 hover:text-ink-100 lg:hidden"
                aria-label="Open navigation"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex min-w-0 items-center gap-2 text-xs">
                <span className="hidden text-ink-500 sm:inline">Workspace</span>
                <span className="hidden text-ink-500 sm:inline">/</span>
                <span className="truncate font-medium text-ink-200">{pageName}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Link
                to="/environment"
                className="hidden max-w-[260px] items-center gap-2 rounded-md border border-line bg-base-900/70 px-2.5 py-1.5 text-2xs text-ink-300 transition-colors hover:border-base-700 hover:text-ink-100 sm:flex"
              >
                <Cpu className="h-3.5 w-3.5 shrink-0 text-accent-cyan/80" />
                <span className="truncate">{environment?.name || 'No environment saved'}</span>
                {environment ? (
                  <span className="ml-1 shrink-0 rounded bg-base-800 px-1 py-px font-mono text-[9px] uppercase text-ink-500">
                    {environment.source === 'preset' ? 'preset' : 'manual'}
                  </span>
                ) : null}
              </Link>
              <ButtonLink to="/analysis/new" variant="primary" size="sm" icon={<Plus className="h-3.5 w-3.5" />} className="hidden sm:inline-flex">
                New Analysis
              </ButtonLink>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8 print:max-w-none print:px-0 print:py-0">{children}</main>

        <footer className="no-print mx-auto flex w-full max-w-[1440px] flex-col gap-1 border-t border-line/40 px-4 py-5 text-2xs text-ink-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>AccelGuard V1 · Rule-based compatibility intelligence</p>
          <p>Understand first. Predict before execution. Mitigate selectively. Verify afterward.</p>
        </footer>
      </div>
    </div>
  );
}

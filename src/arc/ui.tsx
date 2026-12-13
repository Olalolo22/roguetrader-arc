/** Shared pieces for the Arc pages, in the original RogueTrader look. */
import type { ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';
import type { Scoreboard } from '../services/callRecord.ts';
import { suiscanUrl, WALRUS_NETWORK_LABEL } from '../services/morseRead.ts';
import { DEFAULT_RISK_POLICY } from '../services/riskPolicy.ts';
import { useTheme, type Theme } from './theme.ts';

type Page = 'check' | 'record' | 'replay' | 'how' | 'verify';

const NAV: Array<{ id: Page; label: string; href: string }> = [
  { id: 'check', label: 'Check a trade', href: '/' },
  { id: 'record', label: 'Track record', href: '/record' },
  { id: 'replay', label: '30-day test', href: '/replay' },
  { id: 'how', label: 'How it works', href: '/how' }
];

export function Shell({
  children,
  active,
  wide = false
}: {
  children: ReactNode | ((theme: Theme) => ReactNode);
  active?: Page;
  wide?: boolean;
}) {
  const [theme, toggle] = useTheme();
  return (
    <div className="flex min-h-screen flex-col bg-page text-fg">
      <header className="sticky top-0 z-40 border-b border-line bg-page">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:gap-6 sm:px-6">
          <a href="/" className="text-base font-medium tracking-tight text-fg">
            RogueTrader
          </a>
          <nav className="flex min-w-0 items-center gap-1 overflow-x-auto" aria-label="Primary">
            {NAV.map((n) => (
              <a
                key={n.id}
                href={n.href}
                aria-current={active === n.id ? 'page' : undefined}
                className={`h-11 shrink-0 rounded-md px-2.5 text-sm leading-[44px] transition-colors duration-150 sm:px-3 ${
                  active === n.id ? 'active-surface font-medium text-fg' : 'text-fg-2 hover:text-fg'
                }`}
              >
                {n.label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-2 text-xs text-fg-2 md:inline-flex" title="Payments on Arc Testnet, records via Morse">
              <span className="live-dot" aria-hidden />
              Arc Testnet and {WALRUS_NETWORK_LABEL}
            </span>
            <button
              type="button"
              onClick={toggle}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="flex size-11 cursor-pointer items-center justify-center rounded-md border border-line text-fg-2 transition-colors hover:border-line-2 hover:text-fg"
            >
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </div>
      </header>
      <main className={`mx-auto w-full flex-1 px-4 sm:px-6 ${wide ? 'max-w-6xl' : 'max-w-3xl'} py-8 sm:py-10`}>
        {typeof children === 'function' ? children(theme) : children}
      </main>
      <footer className="mx-auto w-full max-w-6xl border-t border-line px-4 py-6 text-xs text-fg-3 sm:px-6">
        Built for the Arc + Walrus Challenge. Payments in USDC on Arc Testnet. Records on {WALRUS_NETWORK_LABEL} via Morse.
        Builds on RogueTrader from Total Recall (<a className="underline hover:text-fg" href="/total-recall">original app</a>).
      </footer>
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-line bg-card p-5 sm:p-6 ${className}`}>{children}</section>;
}

export function Tick({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  const mark = ok === null ? '·' : ok ? '✓' : '✕';
  const color = ok === null ? 'text-fg-3' : ok ? 'text-pos' : 'text-neg';
  return (
    <li className="flex gap-2 text-sm">
      <span className={`w-4 shrink-0 font-mono ${color}`} aria-hidden>
        {mark}
      </span>
      <span className={ok === false ? 'text-neg' : 'text-fg-2'}>{children}</span>
    </li>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div>
      <div className="text-xs text-fg-3">{label}</div>
      <div className="num mt-0.5 text-xl font-medium text-fg">{value}</div>
      {hint && <div className="text-xs text-fg-3">{hint}</div>}
    </div>
  );
}

export function ScoreStrip({ s }: { s: Scoreboard }) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      <Stat label="Paid checks" value={s.calls} />
      <Stat label="Results in" value={s.graded} hint={s.ungraded ? `${s.ungraded} couldn’t be checked` : 'after 6 hours each'} />
      <Stat label="Wiped out" value={s.blewUp} hint={`${s.survived} were safe`} />
      <Stat
        label="Odds with memory vs without"
        value={s.improvementPct === null ? '—' : `${s.improvementPct > 0 ? '+' : ''}${s.improvementPct}%`}
        hint={s.improvementPct === null ? 'needs results first' : 'plus means memory got closer'}
      />
    </div>
  );
}

/** Plain-English note on the 50% "nothing matched" flag, shown wherever "memory vs none" appears. */
export function NoMatchNote({ className = '' }: { className?: string }) {
  const lev = DEFAULT_RISK_POLICY.unfamiliarMaxLeverage;
  const cap = DEFAULT_RISK_POLICY.unfamiliarConfidenceCap;
  return (
    <p className={`text-sm text-fg-2 ${className}`}>
      <strong className="font-medium text-fg">Why the odds can look worse with memory:</strong> when a trade doesn’t look like any
      wipe-out RogueTrader remembers, it limits you to {lev}x and writes down {cap}/{100 - cap} odds of surviving. That {cap}/
      {100 - cap} really means “I don’t know”, not a real guess. At {lev}x almost nothing gets wiped out in 6 hours, so the score
      marks every one of those as badly wrong, even though the {lev}x limit kept people safe.
    </p>
  );
}

export const short = (hex: string, n = 6) => (hex.length > 2 * n + 2 ? `${hex.slice(0, n + 2)}…${hex.slice(-n)}` : hex);

export function when(iso: string | number): string {
  const d = typeof iso === 'number' ? new Date(iso) : new Date(iso);
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function explorerSuiObject(id: string) {
  return suiscanUrl('object', id);
}

export const primaryBtn =
  'group inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-fg px-5 text-sm font-medium text-page transition-all duration-150 ease-out hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';
export const secondaryBtn =
  'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-line-2 bg-raised px-4 text-sm font-medium text-fg-2 transition-all duration-150 hover:border-line-2 hover:text-fg';

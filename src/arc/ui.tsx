/** Small shared pieces for the Arc pages. */
import type { ReactNode } from 'react';
import type { Scoreboard } from '../services/callRecord.ts';
import { suiscanUrl, WALRUS_NETWORK_LABEL } from '../services/morseRead.ts';

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-page text-fg">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <a href="/" className="text-sm font-medium tracking-tight">
            RogueTrader
          </a>
          <nav className="flex items-center gap-4 text-sm text-fg-2">
            <a href="/" className="hover:text-fg">Check a trade</a>
            <a href="/record" className="hover:text-fg">Track record</a>
            <a href="/how" className="hover:text-fg">How it works</a>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8">{children}</main>
      <footer className="mx-auto max-w-3xl px-4 pb-10 text-xs text-fg-3">
        Built for the Arc + Walrus Challenge. Payments in USDC on Arc Testnet. Records on {WALRUS_NETWORK_LABEL} via Morse.
      </footer>
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-card p-5 ${className}`}>{children}</section>;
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
      <div className="num text-lg font-medium text-fg">{value}</div>
      {hint && <div className="text-xs text-fg-3">{hint}</div>}
    </div>
  );
}

export function ScoreStrip({ s }: { s: Scoreboard }) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      <Stat label="Calls locked" value={s.calls} />
      <Stat label="Graded" value={s.graded} hint={s.ungraded ? `${s.ungraded} ungraded` : undefined} />
      <Stat label="Blew up" value={s.blewUp} hint={`${s.survived} survived`} />
      <Stat
        label="Memory vs no memory"
        value={s.improvementPct === null ? '—' : `${s.improvementPct > 0 ? '+' : ''}${s.improvementPct}%`}
        hint={s.improvementPct === null ? 'needs graded calls' : 'better calibrated (Brier)'}
      />
    </div>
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

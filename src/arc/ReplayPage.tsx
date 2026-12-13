/**
 * The 30-day replay: today's rules over past prices. Kept apart from the live
 * record on purpose: different page, different file, different numbers, and
 * nothing here is paid, stored on Walrus or locked on Arc.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReplayFile, ReplayRow } from '../services/replay.ts';
import { Card, NoMatchNote, Shell, Stat, when } from './ui.tsx';

type State = { kind: 'loading' } | { kind: 'missing' } | { kind: 'error'; message: string } | { kind: 'ready'; data: ReplayFile };

const pct = (n: number, d: number) => (d === 0 ? '—' : `${Math.round((n / d) * 100)}%`);

export function ReplayPage() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [asset, setAsset] = useState('All');

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/replay/replay.json', { cache: 'no-store' });
        if (res.status === 404) return setState({ kind: 'missing' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        let json: ReplayFile;
        try {
          json = (await res.json()) as ReplayFile;
        } catch {
          // The site answers unknown paths with the app itself, so "not JSON" means "not generated yet".
          return setState({ kind: 'missing' });
        }
        if (json?.kind !== 'roguetrader.replay') return setState({ kind: 'missing' });
        setState({ kind: 'ready', data: json });
      } catch (err) {
        setState({ kind: 'error', message: (err as Error).message });
      }
    })();
  }, []);

  return (
    <Shell active="replay">
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">Testing RogueTrader on the last 30 days of real prices</h1>
          <p className="text-sm text-fg-2">
            How RogueTrader’s rules would have done on thousands of past trades, instead of a handful of live ones.
          </p>
        </div>

        <Card className="space-y-2 border-dashed border-line-2">
          <p className="text-sm font-medium text-fg">This is a test on past prices, not the live record.</p>
          <p className="text-sm text-fg-2">
            Nothing on this page was paid for, stored on Walrus or locked on Arc, and none of it counts toward the{' '}
            <a className="underline hover:text-fg" href="/record">
              track record
            </a>
            . It uses the same code as a live check, both to suggest the leverage and to decide the result, run on past Binance prices.
          </p>
        </Card>

        {state.kind === 'loading' && <Card><p className="text-sm text-fg-3">Loading the test results…</p></Card>}
        {state.kind === 'missing' && (
          <Card>
            <p className="text-sm text-fg-2">
              The test hasn’t been run yet. Run <code className="num">npm run replay</code> and deploy the file it writes.
            </p>
          </Card>
        )}
        {state.kind === 'error' && <Card><p className="text-sm text-neg">Couldn’t load the test results: {state.message}</p></Card>}
        {state.kind === 'ready' && <Ready data={state.data} asset={asset} setAsset={setAsset} />}
      </div>
    </Shell>
  );
}

function Ready({ data, asset, setAsset }: { data: ReplayFile; asset: string; setAsset: (a: string) => void }) {
  const s = data.summary;
  const sb = s.scoreboard;
  const assets = useMemo(() => ['All', ...Array.from(new Set(data.byTrade.map((t) => t.asset)))], [data]);
  const trades = data.byTrade.filter((t) => asset === 'All' || t.asset === asset);
  const blowUps = useMemo(
    () =>
      data.rows
        .filter((r) => r[8] === 0)
        .sort((a, b) => b[6] - a[6])
        .slice(0, 10),
    [data]
  );
  const memory =
    sb.improvementPct === null ? '—' : `${sb.improvementPct > 0 ? '+' : ''}${sb.improvementPct}%`;

  return (
    <>
      <Card className="space-y-4">
        <p className="text-sm text-fg-2">
          Out of <span className="num">{s.graded.toLocaleString()}</span> test trades, this many lost most of their money within 6 hours:
        </p>
        <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
          <div>
            <div className="num text-5xl font-medium tracking-tight text-fg">{s.blewUpAtAsked}</div>
            <div className="text-sm text-fg-2">at the leverage the trader wanted</div>
          </div>
          <div className="pb-6 text-2xl text-fg-3" aria-hidden>
            →
          </div>
          <div>
            <div className="num text-5xl font-medium tracking-tight text-fg">{s.blewUpAtCap}</div>
            <div className="text-sm text-fg-2">at the leverage RogueTrader suggested</div>
          </div>
        </div>
        <p className="text-sm text-fg-2">
          <span className="num">{s.savedByCap}</span> trades that would have lost most of their money were safe at the leverage RogueTrader suggested.
        </p>
      </Card>

      <Card className="space-y-4">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
          <Stat label="Test trades" value={s.graded.toLocaleString()} hint={s.ungraded ? `${s.ungraded} without enough prices` : undefined} />
          {s.noMatchWindows !== undefined && (
            <Stat label="Didn’t look like any past wipe-out" value={s.noMatchWindows.toLocaleString()} hint={`${pct(s.noMatchWindows, s.graded)} of test trades`} />
          )}
          <Stat label="Odds with memory vs without" value={memory} hint="plus means memory got closer" />
        </div>
        {s.noMatchWindows !== undefined && data.noMatchRule && (
          <p className="text-sm text-fg-2">
            Most test trades didn’t look like any wipe-out RogueTrader remembers. For those it falls back to a simple safety rule:
            no more than {data.noMatchRule.maxLeverage}x. Only trades that looked like a past wipe-out got a limit based on that memory.
          </p>
        )}
        <NoMatchNote />
      </Card>

      <Card className="space-y-2 text-sm text-fg-2">
        <p className="font-medium text-fg">How this was run</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Period: {when(data.fromMs)} to {when(data.toMs)}. A new test trade every {data.stepHours} hours on each coin, betting up
            and down, at 3x, 5x, 10x and 20x.
          </li>
          <li>
            Each trade is followed for {data.windowHours} hours, with prices checked every 5 minutes. It counts as wiped out if it loses
            80% of the money put in. Same code as the live checks.
          </li>
          <li>Memory: the starting set of past wipe-outs RogueTrader ships with, because the live memory can’t say what it would have known on a past date.</li>
          <li>Lending-market data (NAVI) isn’t stored for past dates, so it was left out.</li>
          {data.skippedAssets?.length > 0 && (
            <li>
              Left out because the price source had no data: {data.skippedAssets.map((a) => a.asset).join(', ')}.
            </li>
          )}
          <li>
            Prices: {data.priceSource}. Rules: <span className="num">{data.policyVersion}</span>. Generated {when(data.generatedAt)}.
          </li>
          <li>
            Run it yourself: <code className="num">npm run replay</code>. It needs no keys and saves nothing to Walrus or Arc.
          </li>
        </ul>
      </Card>

      <section className="space-y-3">
        <h2 className="text-xl font-medium tracking-tight">By trade</h2>
        <div className="flex flex-wrap gap-2">
          {assets.map((a) => (
            <button key={a} type="button" className="chip" aria-pressed={asset === a} onClick={() => setAsset(a)}>
              {a === asset ? <strong>{a}</strong> : a}
            </button>
          ))}
        </div>
        <div className="overflow-x-auto rounded-xl border border-line bg-card">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-xs text-fg-3">
              <tr className="border-b border-line">
                <th className="p-3 font-normal">Trade wanted</th>
                <th className="p-3 font-normal">RogueTrader suggested</th>
                <th className="p-3 font-normal">Odds of surviving</th>
                <th className="p-3 text-right font-normal">Test trades</th>
                <th className="p-3 text-right font-normal">Wiped out as wanted</th>
                <th className="p-3 text-right font-normal">Wiped out as suggested</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {trades.map((t) => (
                <tr key={`${t.asset}-${t.side}-${t.askedLeverage}`}>
                  <td className="p-3">
                    {t.side} {t.asset} <span className="num">{t.askedLeverage}x</span>
                  </td>
                  <td className="num p-3">{t.cappedLeverage}x</td>
                  <td className="p-3">
                    <span className="num">{t.confidenceWithMemory}%</span>
                    <span className="text-fg-3"> with memory, </span>
                    <span className="num">{t.confidenceWithout}%</span>
                    <span className="text-fg-3"> without</span>
                  </td>
                  <td className="num p-3 text-right">{t.graded}</td>
                  <td className="num p-3 text-right">{t.blewUpAtAsked}</td>
                  <td className={`num p-3 text-right ${t.blewUpAtCap > 0 ? 'text-neg' : ''}`}>{t.blewUpAtCap}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-medium tracking-tight">Trades still wiped out at the suggested leverage</h2>
        {blowUps.length === 0 ? (
          <Card>
            <p className="text-sm text-fg-2">No test trade was wiped out at the leverage RogueTrader suggested.</p>
          </Card>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
            {blowUps.map((r) => (
              <BlowUp key={`${r[0]}-${r[1]}-${r[2]}-${r[6]}`} r={r} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function BlowUp({ r }: { r: ReplayRow }) {
  const [assetName, side, asked, capped, , , start, entry] = r;
  return (
    <li className="p-4 text-sm">
      {side === 'L' ? 'Long' : 'Short'} {assetName}: wanted <span className="num">{asked}x</span>, RogueTrader suggested{' '}
      <span className="num">{capped}x</span>. Opened {when(start)} at <span className="num">${entry}</span> and still lost most of
      the money within 6 hours.
    </li>
  );
}

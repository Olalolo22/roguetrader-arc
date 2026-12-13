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
          <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">Replay: the same rules on 30 days of real prices</h1>
          <p className="text-sm text-fg-2">
            How today’s fixed rules would have done across hundreds of past windows, instead of a handful of live ones.
          </p>
        </div>

        <Card className="space-y-2 border-dashed border-line-2">
          <p className="text-sm font-medium text-fg">This is a replay, not the live record.</p>
          <p className="text-sm text-fg-2">
            Nothing on this page was paid for, stored on Walrus or locked on Arc, and none of it counts toward the{' '}
            <a className="underline hover:text-fg" href="/record">
              track record
            </a>
            . It uses the same code as a live check to set the cap and grade the window, run over past Binance price candles.
          </p>
        </Card>

        {state.kind === 'loading' && <Card><p className="text-sm text-fg-3">Loading the replay…</p></Card>}
        {state.kind === 'missing' && (
          <Card>
            <p className="text-sm text-fg-2">
              The replay hasn’t been generated yet. Run <code className="num">npm run replay</code> and deploy the file it writes.
            </p>
          </Card>
        )}
        {state.kind === 'error' && <Card><p className="text-sm text-neg">Couldn’t load the replay: {state.message}</p></Card>}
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
          Blow-ups across <span className="num">{s.graded.toLocaleString()}</span> replayed 6-hour windows:
        </p>
        <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
          <div>
            <div className="num text-5xl font-medium tracking-tight text-fg">{s.blewUpAtAsked}</div>
            <div className="text-sm text-fg-2">at the leverage people asked for</div>
          </div>
          <div className="pb-6 text-2xl text-fg-3" aria-hidden>
            →
          </div>
          <div>
            <div className="num text-5xl font-medium tracking-tight text-fg">{s.blewUpAtCap}</div>
            <div className="text-sm text-fg-2">at RogueTrader’s cap</div>
          </div>
        </div>
        <p className="text-sm text-fg-2">
          <span className="num">{s.savedByCap}</span> trades that would have blown up as asked survived at the cap.
        </p>
      </Card>

      <Card className="space-y-4">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
          <Stat label="Windows replayed" value={s.graded.toLocaleString()} hint={s.ungraded ? `${s.ungraded} without enough prices` : undefined} />
          {s.noMatchWindows !== undefined && (
            <Stat label="No remembered blow-up matched" value={s.noMatchWindows.toLocaleString()} hint={`${pct(s.noMatchWindows, s.graded)} of windows`} />
          )}
          <Stat label="Memory vs none" value={memory} hint={`error score ${sb.avgBrierWithMemory ?? '—'} vs ${sb.avgBrierWithout ?? '—'}`} />
        </div>
        {s.noMatchWindows !== undefined && data.noMatchRule && (
          <p className="text-sm text-fg-2">
            In most windows no remembered blow-up matched the trade, so the cap came from the fixed no-match rule (
            {data.noMatchRule.maxLeverage}x), not from a specific memory. Only trades that matched a memory got a cap set by it.
          </p>
        )}
        <NoMatchNote />
      </Card>

      <Card className="space-y-2 text-sm text-fg-2">
        <p className="font-medium text-fg">How this was run</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Period: {when(data.fromMs)} to {when(data.toMs)}. A check every {data.stepHours} hours on each asset, long and short, at
            3x, 5x, 10x and 20x.
          </li>
          <li>Each check is graded over {data.windowHours} hours with the same grading code as a live call: 5-minute candles, danger line at 80% of margin.</li>
          <li>Memory: {data.memorySource}</li>
          <li>{data.naviNote}</li>
          {data.skippedAssets?.length > 0 && (
            <li>
              Left out because the price source had no data: {data.skippedAssets.map((a) => a.asset).join(', ')}.
            </li>
          )}
          <li>
            Prices: {data.priceSource}. Rules: <span className="num">{data.policyVersion}</span>. Generated {when(data.generatedAt)}.
          </li>
          <li>
            Run it yourself: <code className="num">npm run replay</code>. It needs no keys and writes nothing to Walrus or Arc.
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
                <th className="p-3 font-normal">Trade asked</th>
                <th className="p-3 font-normal">Capped to</th>
                <th className="p-3 font-normal">Said it survives</th>
                <th className="p-3 text-right font-normal">Windows</th>
                <th className="p-3 text-right font-normal">Blew up as asked</th>
                <th className="p-3 text-right font-normal">Blew up at cap</th>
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
        <h2 className="text-xl font-medium tracking-tight">Latest blow-ups at the cap</h2>
        {blowUps.length === 0 ? (
          <Card>
            <p className="text-sm text-fg-2">No replayed window blew up at RogueTrader’s cap.</p>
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
      {side === 'L' ? 'Long' : 'Short'} {assetName} asked <span className="num">{asked}x</span>, capped at{' '}
      <span className="num">{capped}x</span>. Opened {when(start)} at <span className="num">${entry}</span> and hit the danger
      line within the window.
    </li>
  );
}

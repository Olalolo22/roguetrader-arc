/** Every call, newest first. Blow-ups are shown exactly like wins. */
import { useEffect, useState } from 'react';
import type { Scoreboard } from '../services/callRecord.ts';
import { api, type IndexedCallJson } from './api.ts';
import { Card, NoMatchNote, ScoreStrip, Shell, when } from './ui.tsx';

export function RecordPage() {
  const [data, setData] = useState<{ calls: IndexedCallJson[]; scoreboard: Scoreboard } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.calls(100).then(setData).catch((err) => setError((err as Error).message));
  }, []);

  return (
    <Shell active="record">
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">Every call, wins and blow-ups</h1>
          <p className="text-sm text-fg-2">
            Every paid check, locked before the outcome was known. Only calls locked on Arc count. Open any of them to verify it
            from your own browser.
          </p>
          <p className="text-sm text-fg-2">
            Want more history? The{' '}
            <a className="underline hover:text-fg" href="/replay">
              30-day replay
            </a>{' '}
            runs the same rules over past prices. It’s kept separate and never counted here.
          </p>
        </div>
        {error && <Card><p className="text-sm text-neg">Couldn't load the record: {error}</p></Card>}
        {!data && !error && <Card><p className="text-sm text-fg-3">Loading…</p></Card>}
        {data && (
          <>
            <Card className="space-y-4">
              <ScoreStrip s={data.scoreboard} />
              <NoMatchNote />
            </Card>
            <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
              {data.calls.length === 0 && <p className="p-5 text-sm text-fg-3">No calls yet.</p>}
              {data.calls.map((c) => {
                const g = c.grade;
                const label = !g
                  ? c.dueForGrading
                    ? 'Due for grading'
                    : `Open until ${when(c.verdict.windowEndsAt)}`
                  : g.outcome === 'blew_up'
                    ? 'Blew up'
                    : g.outcome === 'survived'
                      ? 'Survived'
                      : 'Ungraded';
                const tone = g?.outcome === 'blew_up' ? 'text-neg' : g?.outcome === 'survived' ? 'text-pos' : 'text-fg-3';
                const row = (
                  <>
                    <div className="min-w-0">
                      <div className="text-sm">
                        {c.verdict.side} {c.verdict.asset}: asked {c.verdict.proposedLeverage}x, capped at {c.verdict.cappedLeverage}x,{' '}
                        {c.verdict.confidenceWithMemory}% chance to survive
                      </div>
                      <div className="text-xs text-fg-3">
                        Record #{c.entryId}, {when(c.verdict.createdAt)}
                        {c.problem && <span className="text-neg">. {c.problem}</span>}
                      </div>
                    </div>
                    <div className={`shrink-0 text-sm ${tone}`}>{label}</div>
                  </>
                );
                return c.requestId ? (
                  <a key={c.entryId} href={`/verify/${c.requestId}`} className="flex items-center justify-between gap-3 p-4 hover:bg-raised">
                    {row}
                  </a>
                ) : (
                  <div key={c.entryId} className="flex items-center justify-between gap-3 p-4">
                    {row}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}

/**
 * "Verify this call": your browser reads Arc and Walrus directly and checks
 * that the verdict was locked before the outcome was known and never edited.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Hex } from 'viem';
import { arcTestnet, ledgerAddress, readCall, type OnChainCall } from '../services/arcLedger.ts';
import { brier } from '../services/callRecord.ts';
import { morseReadContext, readStoredCall, type StoredCall } from '../services/morseRead.ts';
import { api, type IndexedCallJson } from './api.ts';
import { Card, Eyebrow, Shell, Tick, when } from './ui.tsx';

type State =
  | { kind: 'loading' }
  | { kind: 'not-locked'; arc: OnChainCall }
  | { kind: 'ready'; arc: OnChainCall; stored: StoredCall; source: 'browser' }
  | { kind: 'server'; call: IndexedCallJson }
  | { kind: 'error'; message: string; canUseServer: boolean };

export function VerifyPage({ requestId }: { requestId: Hex }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [grading, setGrading] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    let arc: OnChainCall;
    try {
      arc = await readCall(requestId);
    } catch (err) {
      setState({ kind: 'error', message: `Couldn't read Arc from your browser: ${(err as Error).message}`, canUseServer: true });
      return;
    }
    if (arc.status !== 'Anchored' && arc.status !== 'Graded') {
      setState({ kind: 'not-locked', arc });
      return;
    }
    try {
      const stored = await readStoredCall(morseReadContext(), arc.morseEntryId);
      setState({ kind: 'ready', arc, stored, source: 'browser' });
    } catch (err) {
      setState({ kind: 'error', message: `Couldn't read Walrus from your browser: ${(err as Error).message}`, canUseServer: true });
    }
  }, [requestId]);

  useEffect(() => {
    load();
  }, [load]);

  async function useServer() {
    setState({ kind: 'loading' });
    try {
      const { calls } = await api.calls(100);
      const call = calls.find((c) => c.requestId?.toLowerCase() === requestId.toLowerCase());
      if (!call) throw new Error('not in the latest 100 calls');
      setState({ kind: 'server', call });
    } catch (err) {
      setState({ kind: 'error', message: `Server check failed too: ${(err as Error).message}`, canUseServer: false });
    }
  }

  async function gradeNow() {
    setGrading('Fetching real prices and grading…');
    try {
      await api.grade(requestId);
      setGrading(null);
      await load();
    } catch (err) {
      setGrading(`Couldn't grade yet: ${(err as Error).message}`);
    }
  }

  return (
    <Shell active="verify">
      <div className="space-y-6">
        <div className="space-y-1">
          <Eyebrow>Verify</Eyebrow>
          <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">Check this call yourself</h1>
          <p className="text-sm text-fg-2">Your browser reads Arc and Walrus directly. RogueTrader's server isn't involved.</p>
          <p className="break-all font-mono text-xs text-fg-3">{requestId}</p>
        </div>

        {state.kind === 'loading' && <Card><p className="text-sm text-fg-3">Reading Arc and Walrus from your browser…</p></Card>}

        {state.kind === 'error' && (
          <Card className="space-y-3">
            <p className="text-sm text-neg">{state.message}</p>
            {state.canUseServer && (
              <button onClick={useServer} className="btn-primary rounded-lg px-3 py-2 text-sm">
                Use RogueTrader's server check instead (less independent)
              </button>
            )}
          </Card>
        )}

        {state.kind === 'not-locked' && (
          <Card>
            <p className="text-sm text-fg-2">
              {state.arc.status === 'None' && 'No payment exists for this ID on Arc.'}
              {state.arc.status === 'Paid' && 'Paid, but no verdict has been locked for it (yet). If none is locked within 15 minutes, the payer can take the fee back.'}
              {state.arc.status === 'Refunded' && 'This payment was refunded, so there is no verdict to verify.'}
            </p>
          </Card>
        )}

        {state.kind === 'ready' && (
          <Ready arc={state.arc} stored={state.stored} grading={grading} onGrade={gradeNow} />
        )}

        {state.kind === 'server' && (
          <Card className="space-y-3">
            <p className="text-xs text-fg-3">Checked by RogueTrader's server, not your browser.</p>
            <ul className="space-y-1.5">
              <Tick ok={state.call.verdictMatches}>Walrus verdict matches the fingerprint locked on Arc</Tick>
              <Tick ok={state.call.gradeMatches}>Walrus grade matches the fingerprint recorded on Arc</Tick>
              <Tick ok={state.call.problem === null}>{state.call.problem ?? 'No problems found'}</Tick>
            </ul>
            <VerdictSummary v={state.call.verdict} grade={state.call.grade} />
          </Card>
        )}
      </div>
    </Shell>
  );
}

function Ready({
  arc,
  stored,
  grading,
  onGrade
}: {
  arc: OnChainCall;
  stored: StoredCall;
  grading: string | null;
  onGrade: () => void;
}) {
  const v = stored.verdict;
  const g = stored.grade;
  const windowEndMs = arc.windowEndsAt * 1000;
  const verdictMatch = stored.verdictSha256.toLowerCase() === arc.verdictSha256.toLowerCase();
  const sameRequest = v.arcRequestId?.toLowerCase() === arc.requestId.toLowerCase();
  const lockedBeforeEnd = arc.anchoredAt > 0 && arc.anchoredAt * 1000 < windowEndMs;
  const windowMatches = Math.abs(Date.parse(v.windowEndsAt) - windowEndMs) < 1000;
  const gradeMatch =
    arc.status === 'Graded' && stored.gradeSha256 ? stored.gradeSha256.toLowerCase() === arc.gradeSha256.toLowerCase() : null;
  const brierOk =
    g && g.outcome !== 'ungraded'
      ? brier(v.confidenceWithMemory, g.outcome === 'survived') === g.brierWithMemory &&
        brier(v.confidenceWithout, g.outcome === 'survived') === g.brierWithout
      : null;
  const due = arc.status === 'Anchored' && Date.now() >= windowEndMs;

  return (
    <>
      <Card className="space-y-3">
        <div className="text-sm font-medium">What your browser just checked</div>
        <ul className="space-y-1.5">
          <Tick ok={verdictMatch}>
            The verdict stored on Walrus (record #{stored.entryId}) has the exact fingerprint locked on Arc. Computed here, in
            your browser.
          </Tick>
          <Tick ok={sameRequest}>The verdict names this payment, so it wasn't borrowed from another call.</Tick>
          <Tick ok={lockedBeforeEnd && windowMatches}>
            Locked on Arc at {when(arc.anchoredAt * 1000)}, before its window closed at {when(windowEndMs)}.
          </Tick>
          <Tick ok={gradeMatch}>
            {arc.status === 'Graded'
              ? `Grade recorded on Arc at ${when(arc.gradedAt * 1000)}, after the window, and it matches the Walrus grade.`
              : 'Not graded yet.'}
          </Tick>
          <Tick ok={brierOk}>
            {brierOk === null ? 'Scores will be checked once graded.' : 'Scores recomputed here from the stored verdict and outcome.'}
          </Tick>
          <Tick ok={stored.versionCount <= 2}>
            The Walrus record has {stored.versionCount} version{stored.versionCount === 1 ? '' : 's'} (verdict, then grade). Earlier
            versions can't be edited.
          </Tick>
        </ul>
        <p className="text-xs text-fg-3">
          Arc state read from the CallLedger contract ({arc.status}). Raw data:{' '}
          <a className="underline" href={`${arcTestnet.blockExplorers.default.url}/address/${ledgerAddress()}`} target="_blank" rel="noreferrer">
            Arc Explorer
          </a>
          .
        </p>
      </Card>

      {due && (
        <Card className="space-y-2">
          <p className="text-sm text-fg-2">The window has closed. Anyone can trigger the grade; it uses real prices and can't be redone.</p>
          <button onClick={onGrade} disabled={!!grading && grading.startsWith('Fetching')} className="btn-primary rounded-lg px-3 py-2 text-sm disabled:opacity-60">
            Grade it now
          </button>
          {grading && <p className="text-xs text-fg-3">{grading}</p>}
        </Card>
      )}

      <Card>
        <VerdictSummary v={v} grade={g} />
      </Card>
    </>
  );
}

function VerdictSummary({ v, grade }: { v: StoredCall['verdict']; grade: StoredCall['grade'] }) {
  return (
    <div className="space-y-3 text-sm">
      <div>
        <span className="text-fg-3">Trade:</span> {v.side} {v.asset} at ${v.priceAtCall}, asked {v.proposedLeverage}x, capped to{' '}
        {v.cappedLeverage}x
      </div>
      <div>
        <span className="text-fg-3">Said it would survive:</span> {v.confidenceWithMemory}% with memory, {v.confidenceWithout}%
        without
      </div>
      <div>
        <span className="text-fg-3">Danger line:</span> ${v.dangerLine} until {when(v.windowEndsAt)}
      </div>
      {grade ? (
        <div className={grade.outcome === 'blew_up' ? 'text-neg' : grade.outcome === 'survived' ? 'text-pos' : 'text-fg-2'}>
          <strong>{grade.outcome === 'blew_up' ? 'Blew up' : grade.outcome === 'survived' ? 'Survived' : 'Ungraded'}.</strong>{' '}
          <span className="text-fg-2">{grade.reason}</span>
          {grade.brierWithMemory !== null && (
            <div className="text-xs text-fg-3">
              Error score (lower is better): {grade.brierWithMemory} with memory vs {grade.brierWithout} without.
            </div>
          )}
        </div>
      ) : (
        <div className="text-fg-3">Waiting for the window to close.</div>
      )}
    </div>
  );
}

/**
 * Home: the original RogueTrader look, with the one Arc flow in the middle:
 * describe a trade -> quote -> pay 0.05 USDC on Arc -> verdict locked on
 * Walrus and Arc before you see it -> verify it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { Hex } from 'viem';
import { ArrowRight, Database, Pause, Play, ShieldCheck } from 'lucide-react';
import type { Scoreboard } from '../services/callRecord.ts';
import { arcTestnet, ledgerAddress } from '../services/arcLedger.ts';
import type { ReplayFile } from '../services/replay.ts';
import { readEnv } from '../services/env.ts';
import { suiscanUrl, WALRUS_NETWORK_LABEL } from '../services/morseRead.ts';
import { api, ApiError, type IndexedCallJson, type LockedResponse, type Quote, type RefundInfo } from './api.ts';
import { ArcMascot } from './ArcMascot.tsx';
import { Card, NoMatchNote, primaryBtn, ScoreStrip, secondaryBtn, Shell, short, when } from './ui.tsx';
import { newRequestId, payForCheck } from './wallet.ts';

const EXAMPLES = ['Long SUI 10x', 'Short BTC 5x', 'Long ETH 8x', 'Long CETUS on social spike, 5x'];

/** Where the proof lives, as real links (null if the build has no address set). */
const LEDGER: string | null = (() => {
  try {
    return ledgerAddress();
  } catch {
    return null;
  }
})();
const PUBLICATION: string | null = readEnv('MORSE_PUBLICATION_ID') ?? null;

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

type Phase =
  | { kind: 'idle' }
  | { kind: 'quoting' }
  | { kind: 'quoted'; quote: Quote }
  | { kind: 'paying'; quote: Quote; step: string; requestId: Hex }
  | { kind: 'locking'; quote: Quote; requestId: Hex; payTxUrl: string }
  | { kind: 'locked'; res: LockedResponse; payTxUrl: string }
  | { kind: 'error'; message: string; refund: RefundInfo | null; requestId: Hex | null };

/** A worked example, labelled as one. Real calls live on the track record. */
const BEATS = [
  {
    tag: '1. You pay',
    title: 'You pay 0.05 USDC on Arc',
    desc: 'One transaction from your own wallet, tagged with a random ID for this check. Nothing is locked yet, so if anything fails from here, the fee comes back.',
    badge: 'Paid, refundable',
    lines: ['> CallLedger.pay(0x7c1e…a4f9) · 0.05 USDC', '  Payer: your wallet', '  Confirmed on Arc Testnet', 'Status: PAID'],
  },
  {
    tag: '2. Wally checks',
    title: 'Your trade meets past blow-ups',
    desc: 'RogueTrader compares your trade with blow-ups it remembers and caps your leverage with fixed rules. No AI model picks the number.',
    badge: 'Fixed rules',
    lines: ['> Long SUI 10x at $0.58', '  Match: NAVI borrow squeeze (strong)', '  Survives: 84% without memory → 41% with it', 'Status: CAPPED 10x → 3x'],
  },
  {
    tag: '3. Locked first',
    title: 'The verdict is locked before you see it',
    desc: 'The verdict goes to Walrus through Morse, and its fingerprint goes on Arc. Arc’s timestamp proves it existed before the outcome did.',
    badge: 'Locked on Walrus + Arc',
    lines: ['> Morse record #12 · version 1', '  sha256 7993ad…2a139', '  Fingerprint stamped on Arc', 'Result: LOCKED, can’t be rewritten'],
  },
  {
    tag: '4. Graded in public',
    title: 'Six hours later, reality grades it',
    desc: 'Real 5-minute price candles decide whether the price touched the danger line. The grade is added to the same record, next to the verdict, and scored.',
    badge: 'Graded',
    lines: ['> Window closed after 6h', '  72 candles · worst price $0.552', '  Danger line $0.4253 never touched', 'Result: SURVIVED, scored with and without memory'],
  },
];

export function CheckPage() {
  const [trade, setTrade] = useState(EXAMPLES[0]);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [score, setScore] = useState<Scoreboard | null>(null);
  const [latest, setLatest] = useState<IndexedCallJson | null>(null);
  const [latestGraded, setLatestGraded] = useState<IndexedCallJson | null>(null);
  const [replay, setReplay] = useState<ReplayFile['summary'] | null>(null);
  const [beat, setBeat] = useState(0);
  const [auto, setAuto] = useState(() => !reducedMotion());

  useEffect(() => {
    api
      .calls(20)
      .then((r) => {
        setScore(r.scoreboard);
        setLatest(r.calls.find((c) => c.verdictMatches && c.requestId) ?? null);
        setLatestGraded(r.calls.find((c) => c.requestId && c.grade && c.grade.outcome !== 'ungraded') ?? null);
      })
      .catch(() => setScore(null));
    fetch('/replay/replay.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: ReplayFile | null) => setReplay(j?.kind === 'roguetrader.replay' ? j.summary : null))
      .catch(() => setReplay(null));
  }, []);

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setBeat((b) => (b + 1) % BEATS.length), 4500);
    return () => clearInterval(t);
  }, [auto]);

  async function getQuote() {
    setPhase({ kind: 'quoting' });
    try {
      setPhase({ kind: 'quoted', quote: await api.quote(trade) });
    } catch (err) {
      setPhase({ kind: 'error', message: (err as Error).message, refund: null, requestId: null });
    }
  }

  async function payAndCheck(quote: Quote) {
    const requestId = newRequestId();
    let payTxUrl = '';
    try {
      setPhase({ kind: 'paying', quote, step: 'Starting', requestId });
      const paid = await payForCheck(quote.payment.contract, requestId, BigInt(quote.payment.feeWei), (step) =>
        setPhase({ kind: 'paying', quote, step, requestId })
      );
      payTxUrl = paid.txUrl;
      setPhase({ kind: 'locking', quote, requestId, payTxUrl });
      setPhase({ kind: 'locked', res: await api.check(requestId, trade), payTxUrl });
    } catch (err) {
      const refund = err instanceof ApiError ? err.refund : null;
      setPhase({ kind: 'error', message: (err as Error).message, refund, requestId: payTxUrl ? requestId : null });
    }
  }

  const busy = phase.kind === 'quoting' || phase.kind === 'paying' || phase.kind === 'locking';
  const current = BEATS[beat];
  const latestId = latest?.requestId ?? null;
  const scrollToCheck = () =>
    document.getElementById('check')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });

  return (
    <Shell active="check" wide>
      {(theme) => (
        <div className="space-y-20 pb-8 sm:space-y-28">
          {/* ─── Hero ─── */}
          <section className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <div className="space-y-2">
                <h1 className="text-4xl font-medium tracking-tight text-fg [text-wrap:balance] sm:text-6xl sm:leading-[1.08]">
                  A risk checker that can’t hide its bad calls.{' '}
                  <span className="mt-2 inline-block border-b-2 border-fg pb-1">Every verdict is locked before you see it.</span>
                </h1>
                {latest && (
                  <p className="num text-xs text-fg-3">
                    Latest seal: record #{latest.entryId}, locked {when(latest.verdict.createdAt)}
                  </p>
                )}
              </div>

              <p className="max-w-xl text-base leading-relaxed text-fg-2 sm:text-lg">
                Check a leveraged trade before you place it. RogueTrader caps your leverage using past blow-ups it
                remembers, locks its verdict on Walrus and Arc, then grades itself against the real price when the
                window ends. Wins and blow-ups stay on the record.
              </p>

              {replay && replay.graded > 0 && (
                <a
                  href="/replay"
                  className="block max-w-xl rounded-xl border border-line-2 bg-card p-4 transition-colors hover:border-fg-3"
                >
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="num text-3xl font-medium tracking-tight text-fg">
                      {replay.blewUpAtAsked} → {replay.blewUpAtCap}
                    </span>
                    <span className="text-sm text-fg-2">
                      trades lost most of their money: at the leverage traders wanted, then at the leverage RogueTrader suggested
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-fg-3">
                    A test of RogueTrader’s rules on the last 30 days of real prices ({replay.graded.toLocaleString()} trades), kept
                    separate from the live checks. See how it was done.
                  </p>
                </a>
              )}

              {score && (
                <p className="text-sm text-fg-2">
                  So far:{' '}
                  <a className="underline hover:text-fg" href="/record">
                    <span className="num">{score.calls}</span> calls locked, <span className="num">{score.graded}</span> graded in public
                  </a>
                  .
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button type="button" onClick={scrollToCheck} className={primaryBtn}>
                  Check a trade
                  <ArrowRight className="size-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                </button>
                <a href="/record" className={secondaryBtn}>
                  <Database className="size-4" />
                  See the track record
                </a>
                {latestId && (
                  <a href={`/verify/${latestId}`} className={secondaryBtn}>
                    <ShieldCheck className="size-4" />
                    Verify a call
                  </a>
                )}
              </div>
            </div>
            <div className="relative flex items-center justify-center lg:col-span-5">
              <ArcMascot theme={theme} score={score} />
            </div>
          </section>

          {/* ─── The one flow ─── */}
          <section id="check" className="mx-auto max-w-3xl scroll-mt-20 space-y-5">
            <div>
              <h2 className="text-2xl font-medium tracking-tight text-fg sm:text-3xl">
                Describe it, pay 0.05 USDC, get a verdict that can’t be taken back
              </h2>
            </div>

            <Card className="space-y-4">
              <label htmlFor="trade" className="block text-sm font-medium">
                1. Your trade: side, asset and leverage
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="trade"
                  value={trade}
                  maxLength={280}
                  onChange={(e) => {
                    setTrade(e.target.value);
                    if (phase.kind === 'quoted' || phase.kind === 'error') setPhase({ kind: 'idle' });
                  }}
                  disabled={busy}
                  placeholder="e.g. Long SUI 10x"
                  className="h-11 min-w-0 flex-1 rounded-lg border border-line-2 bg-page px-3.5 text-base text-fg placeholder:text-fg-3 focus:border-fg-3"
                />
                <button onClick={getQuote} disabled={busy || !trade.trim()} className={primaryBtn}>
                  Get quote
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    disabled={busy}
                    onClick={() => {
                      setTrade(ex);
                      setPhase({ kind: 'idle' });
                    }}
                    className="chip"
                  >
                    {ex}
                  </button>
                ))}
              </div>
              <p className="text-xs text-fg-3">Supported: SUI, CETUS, WAL, BTC, ETH, SOL. The quote is free.</p>
            </Card>

            {(phase.kind === 'quoted' || phase.kind === 'paying' || phase.kind === 'locking') && (
              <QuoteCard
                quote={phase.quote}
                busy={busy}
                step={
                  phase.kind === 'paying'
                    ? phase.step
                    : phase.kind === 'locking'
                      ? 'Locking on Walrus, then Arc (about 15 seconds)'
                      : null
                }
                onPay={() => payAndCheck(phase.quote)}
              />
            )}

            {phase.kind === 'locked' && <VerdictCard res={phase.res} payTxUrl={phase.payTxUrl} />}

            {phase.kind === 'error' && (
              <Card className="space-y-2 border-neg/40">
                <div className="text-sm font-medium text-neg">That didn’t work</div>
                <p className="text-sm text-fg-2">{phase.message}</p>
                {phase.refund && (
                  <p className="text-sm text-fg-2">
                    {phase.refund.note}{' '}
                    {phase.refund.txUrl && (
                      <a className="underline" href={phase.refund.txUrl} target="_blank" rel="noreferrer">
                        See the refund on Arc
                      </a>
                    )}
                  </p>
                )}
              </Card>
            )}

            {!(window as unknown as { ethereum?: unknown }).ethereum && phase.kind !== 'locked' && latestId && (
              <p className="text-sm text-fg-2">
                No wallet handy?{' '}
                <a className="underline" href={`/verify/${latestId}`}>
                  Open the latest locked call and verify it yourself
                </a>
                .
              </p>
            )}
          </section>

          {/* ─── How it works in 20 seconds ─── */}
          <section className="space-y-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-2xl font-medium tracking-tight text-fg sm:text-3xl">
                  It commits first, then reality keeps score
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setAuto((a) => !a)}
                aria-pressed={auto}
                className="flex h-11 cursor-pointer items-center gap-2 self-start rounded-md border border-line-2 px-3 text-sm text-fg-2 transition-colors hover:text-fg"
              >
                {auto ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                {auto ? 'Pause the example' : 'Play the example'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
              {BEATS.map((b, i) => (
                <button
                  key={b.tag}
                  type="button"
                  onClick={() => {
                    setBeat(i);
                    setAuto(false);
                  }}
                  aria-pressed={beat === i}
                  className={`cursor-pointer rounded-lg border p-3 text-left transition-colors duration-200 sm:p-4 ${
                    beat === i ? 'border-fg bg-raised' : 'border-line bg-card hover:border-line-2'
                  }`}
                >
                  <div className="truncate text-xs text-fg-3">{b.tag}</div>
                  <div className="mt-1.5 truncate text-sm font-medium text-fg">{b.title}</div>
                </button>
              ))}
            </div>

            <div className="overflow-hidden rounded-xl border border-line bg-card">
              <div className="flex items-center justify-between gap-3 bg-raised px-4 py-3">
                <span className="text-xs text-fg-2">Example call, not a real one. Real calls are on the track record.</span>
                <span className="shrink-0 rounded-md border border-line-2 bg-page px-2 py-0.5 text-xs text-fg-2">{current.badge}</span>
              </div>
              <div className="grid grid-cols-1 items-center gap-6 p-6 lg:grid-cols-12">
                <div className="space-y-2 lg:col-span-5">
                  <div className="text-xs text-fg-3">{current.tag}</div>
                  <h3 className="text-xl font-medium text-fg">{current.title}</h3>
                  <p className="text-sm leading-relaxed text-fg-2">{current.desc}</p>
                </div>
                <div className="space-y-2 rounded-lg border border-line bg-page p-4 font-mono text-xs lg:col-span-7">
                  {current.lines.map((line) => (
                    <div
                      key={line}
                      className={`leading-relaxed ${
                        line.startsWith('>')
                          ? 'font-semibold text-fg'
                          : line.startsWith('Status') || line.startsWith('Result')
                            ? 'font-semibold text-fg'
                            : 'text-fg-3'
                      }`}
                    >
                      {line}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* ─── Where the proof lives ─── */}
          <section className="space-y-6">
            <h2 className="text-2xl font-medium tracking-tight text-fg sm:text-3xl">
              Arc keeps the money and the clock. Walrus keeps the record.
            </h2>
            <dl className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
              <LedgerRow
                term="The money and the clock"
                where={
                  LEDGER ? (
                    <a className="num underline hover:text-fg" href={`${arcTestnet.blockExplorers.default.url}/address/${LEDGER}`} target="_blank" rel="noreferrer">
                      CallLedger {short(LEDGER, 4)} on Arc
                    </a>
                  ) : (
                    'CallLedger contract on Arc'
                  )
                }
              >
                Each check is paid in USDC on Arc. The contract refunds failed checks, refuses reused payments and won’t accept a
                grade before the window ends.
              </LedgerRow>
              <LedgerRow
                term="The record"
                where={
                  PUBLICATION ? (
                    <a className="num underline hover:text-fg" href={suiscanUrl('object', PUBLICATION)} target="_blank" rel="noreferrer">
                      Morse {short(PUBLICATION, 4)} on {WALRUS_NETWORK_LABEL}
                    </a>
                  ) : (
                    `Morse on ${WALRUS_NETWORK_LABEL}`
                  )
                }
              >
                Each call is one Morse record: the verdict first, the grade added later as a new version. Old versions stay
                readable, so nothing gets quietly rewritten.
              </LedgerRow>
              <LedgerRow term="The grade" where="Real 5-minute price candles">
                When the window closes, real price candles decide whether the danger line was hit. If prices are unavailable, the
                call waits. It’s never guessed.
              </LedgerRow>
              <LedgerRow term="The memory" where="Error score, with and without it">
                Every call is scored twice: with RogueTrader’s memory of past blow-ups and without it. The record shows whether
                remembering actually helps.
              </LedgerRow>
            </dl>
          </section>

          {/* ─── Record + CTA ─── */}
          <section className="space-y-6">
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium">The public record so far</div>
                <a href="/record" className="text-sm text-fg-2 underline hover:text-fg">
                  See every call
                </a>
              </div>
              {score ? <ScoreStrip s={score} /> : <p className="text-sm text-fg-3">Loading the record…</p>}
              <NoMatchNote />
            </Card>
            {latestGraded?.requestId && latestGraded.grade && (
              <a
                href={`/verify/${latestGraded.requestId}`}
                className="flex flex-col gap-3 rounded-xl border border-line bg-card p-5 transition-colors hover:border-line-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="text-xs text-fg-3">Latest graded call, record #{latestGraded.entryId}</div>
                  <div className="text-sm text-fg">
                    {latestGraded.verdict.side} {latestGraded.verdict.asset}: asked {latestGraded.verdict.proposedLeverage}x, capped at{' '}
                    {latestGraded.verdict.cappedLeverage}x, said {latestGraded.verdict.confidenceWithMemory}% chance to survive.{' '}
                    <strong className={latestGraded.grade.outcome === 'blew_up' ? 'text-neg' : 'text-pos'}>
                      {latestGraded.grade.outcome === 'blew_up' ? 'It blew up.' : 'It survived.'}
                    </strong>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-sm font-medium text-fg underline">
                  Verify it yourself
                  <ArrowRight className="size-4" aria-hidden />
                </span>
              </a>
            )}
          </section>
        </div>
      )}
    </Shell>
  );
}

function LedgerRow({ term, where, children }: { term: string; where: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-2 p-5 sm:grid-cols-[minmax(0,15rem)_1fr] sm:gap-6">
      <dt className="space-y-0.5">
        <div className="text-base font-medium text-fg">{term}</div>
        <div className="text-xs text-fg-3">{where}</div>
      </dt>
      <dd className="text-sm leading-relaxed text-fg-2">{children}</dd>
    </div>
  );
}

function QuoteCard({ quote, busy, step, onPay }: { quote: Quote; busy: boolean; step: string | null; onPay: () => void }) {
  const p = quote.parsed;
  return (
    <Card className="space-y-4">
      <div className="text-sm font-medium">2. Pay and lock the check</div>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Field label="Trade">
          {p.side} {p.asset} {p.leverage}x
        </Field>
        <Field label="Price now">
          <span className="num">${quote.price}</span>
        </Field>
        <Field label="Graded over">next {quote.windowHours} hours</Field>
        <Field label="Fee">{quote.payment.feeUsdc} USDC on Arc</Field>
      </dl>
      <button onClick={onPay} disabled={busy} className={`${primaryBtn} w-full`}>
        {busy ? step ?? 'Working…' : `Pay ${quote.payment.feeUsdc} USDC and check`}
      </button>
      <p className="text-xs text-fg-3">
        If anything fails before the verdict is locked, the fee is refunded automatically. If the server never answers,
        you can take it back yourself after 15 minutes.
      </p>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-fg-3">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

function VerdictCard({ res, payTxUrl }: { res: LockedResponse; payTxUrl: string }) {
  const v = res.verdict;
  const capped = v.cappedLeverage < v.proposedLeverage;
  return (
    <Card className="space-y-5 border-line-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-sm text-fg-2">Locked before you saw it</div>
          <div className="mt-1 text-2xl font-medium">
            {capped ? (
              <>
                Cut to <span className="num">{v.cappedLeverage}x</span>{' '}
                <span className="text-base text-fg-3">from {v.proposedLeverage}x</span>
              </>
            ) : (
              <>
                <span className="num">{v.proposedLeverage}x</span> is within limits
              </>
            )}
          </div>
        </div>
        <a href={`/verify/${res.requestId}`} className={primaryBtn}>
          Verify this call
        </a>
      </div>

      <p className="text-sm text-fg-2">{res.explanation}</p>

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Field label="Survives">
          <span className="num">{v.confidenceWithMemory}%</span>
          <div className="text-xs text-fg-3">{v.confidenceWithout}% without memory</div>
          {v.matchedMemoryIds.length === 0 && (
            <div className="text-xs text-fg-3">This trade didn’t look like any past wipe-out, so 50% here means “I don’t know”, not a real guess.</div>
          )}
        </Field>
        <Field label="Danger line">
          <span className="num">${v.dangerLine}</span>
          <div className="text-xs text-fg-3">80% of margin at {v.cappedLeverage}x</div>
        </Field>
        <Field label="Price at check">
          <span className="num">${v.priceAtCall}</span>
        </Field>
        <Field label="Graded at">{when(v.windowEndsAt)}</Field>
      </dl>

      <div className="rounded-lg bg-raised p-3 text-sm text-fg-2">
        <strong className="text-fg">How to read this:</strong> if the price touches the danger line before the window ends,
        this call counts as a blow-up. Either way, the grade is added to the same record and scored, so a confident wrong
        call hurts the track record.
      </div>

      <ul className="space-y-1 text-xs text-fg-3">
        <li>
          Paid on Arc:{' '}
          <a className="underline" href={payTxUrl} target="_blank" rel="noreferrer">
            payment
          </a>
        </li>
        <li>
          Locked on Arc:{' '}
          <a className="num underline" href={res.proof.arcAnchorTxUrl} target="_blank" rel="noreferrer">
            {short(res.proof.arcAnchorTx)}
          </a>
        </li>
        <li>
          Stored on {WALRUS_NETWORK_LABEL}:{' '}
          <a className="underline" href={res.proof.suiTxUrl} target="_blank" rel="noreferrer">
            record #{res.proof.morseEntryId}
          </a>
        </li>
        <li>
          Memory: {res.inputs.recall.source === 'live_relayer' ? 'live Walrus Memory' : 'local index'}
          {res.inputs.recall.note ? ` (${res.inputs.recall.note})` : ''}. Rules {res.inputs.policyVersion}.
        </li>
        {res.inputs.navi && (
          <li>
            NAVI borrow:{' '}
            {res.inputs.navi.borrowUtilizationPct === null
              ? `unavailable (${res.inputs.navi.source})`
              : `${res.inputs.navi.borrowUtilizationPct.toFixed(1)}% (${res.inputs.navi.source})`}
          </li>
        )}
      </ul>
    </Card>
  );
}

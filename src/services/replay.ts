/**
 * The 30-day replay: today's fixed rules run over past prices.
 *
 * This is NOT the live record. Nothing here is paid for, stored on Walrus or
 * locked on Arc, and the output lives in its own file and on its own page.
 * It exists to answer one question with more than a handful of calls:
 * how would these exact rules have done across many real price windows?
 *
 * It reuses the live code paths on purpose:
 *   - parseTradeIntent + baselineFor + rankMemoriesLocally + computeRiskCalibration
 *     decide the cap and the two confidences, exactly as runRiskCheck does
 *   - buildVerdict + gradeCall decide the danger line and the outcome
 *   - scoreboard computes the with/without-memory error scores
 *
 * Two inputs can't be known for past dates, and the output says so:
 *   - memory comes from the local seed index, not the live Walrus Memory relayer
 *   - NAVI borrow utilization is treated as unavailable
 *
 * Pure: no network. The script in scripts/replay.ts fetches the candles.
 */

import { buildVerdict, DEFAULT_WINDOW_MS, gradeCall, scoreboard, type Grade, type PriceSample, type Scoreboard, type Side } from './callRecord.js';
import type { Candle } from './priceFeed.js';
import { baselineFor } from './riskBaseline.js';
import { POLICY_VERSION } from './riskCheck.js';
import type { RecallMatchQuality } from '../types/index.js';
import {
  computeRiskCalibration,
  DEFAULT_RISK_POLICY,
  INITIAL_WALRUS_MEMORIES,
  normalizePolicy,
  parseTradeIntent,
  rankMemoriesLocally
} from './riskPolicy.js';

export const REPLAY_SCHEMA = 1;

export interface ReplayTrade {
  asset: string;
  side: Side;
  leverage: number;
}

export interface ReplayVerdictInputs {
  asset: string;
  side: Side;
  proposedLeverage: number;
  cappedLeverage: number;
  confidenceWithMemory: number;
  confidenceWithout: number;
  matchedMemoryIds: string[];
  /** UNFAMILIAR_REGIME means no remembered blow-up matched, so the fixed no-match rule set the cap and the 50%. */
  matchQuality: RecallMatchQuality;
}

/** The risk check for one trade, with the inputs a replay can honestly know. */
export function replayRiskCheck(trade: ReplayTrade): ReplayVerdictInputs {
  const text = `${trade.side} ${trade.asset} ${trade.leverage}x`;
  const parsed = parseTradeIntent(text);
  const policy = normalizePolicy(DEFAULT_RISK_POLICY);
  const { query, statelessConfidence } = baselineFor(parsed, text);
  const ranked = rankMemoriesLocally(query, INITIAL_WALRUS_MEMORIES, policy, 3);
  const calibration = computeRiskCalibration({
    proposedLeverage: parsed.leverage,
    statelessConfidence,
    ranked,
    policy,
    liveNaviUtilizationPct: null,
    isSuiTrackedAsset: parsed.isSuiTrackedAsset
  });
  return {
    asset: parsed.asset,
    side: parsed.side,
    proposedLeverage: parsed.leverage,
    cappedLeverage: Math.min(parsed.leverage, calibration.calibratedLeverage),
    confidenceWithMemory: calibration.walrusConfidence,
    confidenceWithout: statelessConfidence,
    matchedMemoryIds: ranked.results.map((m) => m.id),
    matchQuality: calibration.matchQuality
  };
}

/** Outcome codes in the compact rows: 1 survived, 0 blew up, -1 not enough prices. */
export type OutcomeCode = 1 | 0 | -1;

/**
 * One replayed window, kept compact for the JSON file:
 * [asset, side, askedX, cappedX, confWithMemory, confWithout, startMs, entryPrice, outcomeAtCap, outcomeAtAsked]
 */
export type ReplayRow = [string, 'L' | 'S', number, number, number, number, number, number, OutcomeCode, OutcomeCode];

export interface ReplayTradeSummary {
  asset: string;
  side: Side;
  askedLeverage: number;
  cappedLeverage: number;
  confidenceWithMemory: number;
  confidenceWithout: number;
  matchQuality: RecallMatchQuality;
  windows: number;
  graded: number;
  blewUpAtAsked: number;
  blewUpAtCap: number;
}

export interface ReplaySummary {
  windows: number;
  graded: number;
  ungraded: number;
  /** Graded windows where the asked leverage blew up. */
  blewUpAtAsked: number;
  /** Graded windows where RogueTrader's capped leverage blew up. */
  blewUpAtCap: number;
  /** Asked leverage blew up, capped leverage survived. */
  savedByCap: number;
  /** Graded windows where no remembered blow-up matched (the no-match rule applied). */
  noMatchWindows: number;
  /** Same scoring as the live record, over every graded window. */
  scoreboard: Scoreboard;
}

export interface ReplayResult {
  rows: ReplayRow[];
  byTrade: ReplayTradeSummary[];
  summary: ReplaySummary;
}

const code = (g: Grade): OutcomeCode => (g.outcome === 'survived' ? 1 : g.outcome === 'blew_up' ? 0 : -1);

/** First index whose candle opens at or after t (candles sorted by open time). */
function lowerBound(candles: Candle[], t: number): number {
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].at < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Replay every trade at every start time in [fromMs, toMs) stepping by stepMs.
 * A start is skipped when no candle opens exactly at it (no entry price).
 */
export function runReplay(input: {
  candlesByAsset: Record<string, Candle[]>;
  trades: ReplayTrade[];
  fromMs: number;
  toMs: number;
  stepMs: number;
  windowMs?: number;
  priceSourceId: string;
}): ReplayResult {
  const windowMs = input.windowMs ?? DEFAULT_WINDOW_MS;
  if (!(input.stepMs > 0)) throw new RangeError('stepMs must be > 0');
  const rows: ReplayRow[] = [];
  const capGrades: Grade[] = [];
  const byTrade: ReplayTradeSummary[] = [];

  for (const trade of input.trades) {
    const v = replayRiskCheck(trade);
    const candles = [...(input.candlesByAsset[trade.asset] ?? [])].sort((a, b) => a.at - b.at);
    const t: ReplayTradeSummary = {
      asset: v.asset,
      side: v.side,
      askedLeverage: v.proposedLeverage,
      cappedLeverage: v.cappedLeverage,
      confidenceWithMemory: v.confidenceWithMemory,
      confidenceWithout: v.confidenceWithout,
      matchQuality: v.matchQuality,
      windows: 0,
      graded: 0,
      blewUpAtAsked: 0,
      blewUpAtCap: 0
    };

    for (let start = input.fromMs; start < input.toMs; start += input.stepMs) {
      const i = lowerBound(candles, start);
      if (i >= candles.length || candles[i].at !== start) continue;
      const end = start + windowMs;
      const j = lowerBound(candles, end + 1);
      const samples: PriceSample[] = candles
        .slice(i, j)
        .map((c) => ({ at: c.at, price: v.side === 'Long' ? c.low : c.high }));
      const entry = candles[i].open;
      const base = {
        now: start,
        asset: v.asset,
        side: v.side,
        proposedLeverage: v.proposedLeverage,
        confidenceWithMemory: v.confidenceWithMemory,
        confidenceWithout: v.confidenceWithout,
        priceAtCall: entry,
        priceSource: input.priceSourceId,
        matchedMemoryIds: v.matchedMemoryIds,
        policyVersion: POLICY_VERSION,
        arcRequestId: null,
        windowMs
      };
      const atCap = gradeCall(
        buildVerdict({ ...base, callId: `replay-${v.asset}-${v.side}-${v.proposedLeverage}-${start}`, cappedLeverage: v.cappedLeverage }),
        samples,
        end,
        input.priceSourceId
      );
      const atAsked = gradeCall(
        buildVerdict({ ...base, callId: `replay-asked-${v.asset}-${v.side}-${v.proposedLeverage}-${start}`, cappedLeverage: v.proposedLeverage }),
        samples,
        end,
        input.priceSourceId
      );

      t.windows++;
      capGrades.push(atCap);
      if (atCap.outcome !== 'ungraded' && atAsked.outcome !== 'ungraded') {
        t.graded++;
        if (atAsked.outcome === 'blew_up') t.blewUpAtAsked++;
        if (atCap.outcome === 'blew_up') t.blewUpAtCap++;
      }
      rows.push([
        v.asset,
        v.side === 'Long' ? 'L' : 'S',
        v.proposedLeverage,
        v.cappedLeverage,
        v.confidenceWithMemory,
        v.confidenceWithout,
        start,
        entry,
        code(atCap),
        code(atAsked)
      ]);
    }
    byTrade.push(t);
  }

  const graded = rows.filter((r) => r[8] !== -1 && r[9] !== -1);
  return {
    rows,
    byTrade,
    summary: {
      windows: rows.length,
      graded: graded.length,
      ungraded: rows.length - graded.length,
      blewUpAtAsked: graded.filter((r) => r[9] === 0).length,
      blewUpAtCap: graded.filter((r) => r[8] === 0).length,
      savedByCap: graded.filter((r) => r[9] === 0 && r[8] === 1).length,
      noMatchWindows: byTrade.filter((t) => t.matchQuality === 'UNFAMILIAR_REGIME').reduce((n, t) => n + t.graded, 0),
      scoreboard: scoreboard(capGrades, rows.length)
    }
  };
}

/** The default grid: every supported asset, both sides, four leverages. */
export function defaultReplayTrades(assets: string[], leverages = [3, 5, 10, 20]): ReplayTrade[] {
  const out: ReplayTrade[] = [];
  for (const asset of assets) {
    for (const side of ['Long', 'Short'] as const) {
      for (const leverage of leverages) out.push({ asset, side, leverage });
    }
  }
  return out;
}

/** What the replay file holds. The page reads this and nothing else. */
export interface ReplayFile {
  kind: 'roguetrader.replay';
  schema: typeof REPLAY_SCHEMA;
  generatedAt: string;
  policyVersion: string;
  priceSource: string;
  fromMs: number;
  toMs: number;
  stepHours: number;
  windowHours: number;
  memorySource: string;
  naviNote: string;
  /** The fixed rule used when no remembered blow-up matches. */
  noMatchRule: { maxLeverage: number; confidenceCapPct: number };
  /** Assets the price source couldn't provide. Reported, never filled in. */
  skippedAssets: Array<{ asset: string; reason: string }>;
  summary: ReplaySummary;
  byTrade: ReplayTradeSummary[];
  rows: ReplayRow[];
}

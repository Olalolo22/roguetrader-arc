/**
 * The risk check itself, shared by the Arc endpoint and the CLI.
 *
 * Fixed rules only: memory recall + computeRiskCalibration decide the cap and
 * the confidence. No model decides about money. The user can't pass a custom
 * policy here, because a paid verdict is graded in public and must use the
 * same published rules for everyone.
 *
 * Every live input reports where it came from (or that it was unavailable),
 * so nothing falls back silently.
 */

import type { NaviBorrowMetrics, WalrusMemoryItem } from '../types/index.js';
import { readEnv } from './env.js';
import { fetchLiveNaviSuiMetrics } from './naviOracle.js';
import {
  classifyMatchQuality,
  computeRiskCalibration,
  DEFAULT_RISK_POLICY,
  inferMemoryCategory,
  INITIAL_WALRUS_MEMORIES,
  normalizePolicy,
  parseTradeIntent,
  rankMemoriesLocally,
  type CalibrationOutcome,
  type ParsedTradeIntent
} from './riskPolicy.js';

/** Bump when the rules change, so old verdicts stay tied to the rules they used. */
export const POLICY_VERSION = 'rt-arc-1';

const PRESET_QUERIES: Record<string, { query: string; statelessConfidence: number }> = {
  'oct-navi-trap': {
    query: 'SUI breakout Cetus $14.2M NAVI borrow crowding >75% long-squeeze',
    statelessConfidence: 84
  },
  'pyth-epoch-latency': {
    query: 'Pyth oracle latency epoch 512 AMM discount',
    statelessConfidence: 81
  },
  'cetus-institutional-breakout': {
    query: 'SUI institutional breakout Cetus DeepBook spread spot bid absorption',
    statelessConfidence: 74
  },
  'meme-euphoria-trap': {
    query: 'CETUS retail social euphoria spike DeepBook bid depth bull-trap',
    statelessConfidence: 94
  }
};

export interface RiskCheckResult {
  parsed: ParsedTradeIntent;
  statelessConfidence: number;
  calibration: CalibrationOutcome;
  matchedMemoryIds: string[];
  recall: { source: 'live_relayer' | 'local_index'; note: string | null };
  navi: Pick<NaviBorrowMetrics, 'borrowUtilizationPct' | 'source' | 'fetchedAt'> | null;
  policyVersion: string;
}

async function recallFromRelayer(query: string): Promise<WalrusMemoryItem[] | null> {
  const key = readEnv('MEMWAL_KEY');
  const accountId = readEnv('MEMWAL_ACCOUNT_ID');
  if (!key || !accountId) return null;
  const { MemWal } = await import('@mysten-incubation/memwal');
  const client = MemWal.create({
    key,
    accountId,
    serverUrl: 'https://relayer.memory.walrus.xyz',
    namespace: 'roguetrader',
    recallTimeoutMs: 4000
  });
  const res = await client.recall({ query, limit: 3 });
  if (!res || !Array.isArray(res.results)) return [];
  return res.results.map((r: any, idx: number) => {
    const seed = INITIAL_WALRUS_MEMORIES.find((m) => m.blobId === r.blob_id);
    const dist = typeof r.distance === 'number' && Number.isFinite(r.distance) ? r.distance : 1;
    return {
      id: seed?.id ?? `relayer-${idx}`,
      blobId: r.blob_id || '',
      text: r.text || '',
      category: seed?.category || inferMemoryCategory(r.text || ''),
      timestamp: r.created_at || seed?.timestamp || new Date().toISOString(),
      similarityScore: Math.max(0, Math.min(1, Number((1 - dist).toFixed(2)))),
      weightImpact: seed?.weightImpact || '-30% Confidence',
      tatumCheckpoint: seed?.tatumCheckpoint
    };
  });
}

export async function runRiskCheck(tradeText: string): Promise<RiskCheckResult> {
  const parsed = parseTradeIntent(tradeText);
  const policy = normalizePolicy(DEFAULT_RISK_POLICY);
  const preset = parsed.regimeId ? PRESET_QUERIES[parsed.regimeId] : undefined;
  const query = preset?.query ?? tradeText;
  const statelessConfidence =
    preset?.statelessConfidence ?? Math.min(92, 72 + Math.round(parsed.leverage * 3));

  // Memory recall: live relayer when configured, otherwise the local index. Either way it's reported.
  let ranked = rankMemoriesLocally(query, INITIAL_WALRUS_MEMORIES, policy, 3);
  let recall: RiskCheckResult['recall'] = { source: 'local_index', note: null };
  try {
    const items = await recallFromRelayer(query);
    if (items === null) {
      recall = { source: 'local_index', note: 'live relayer not configured' };
    } else {
      items.sort((a, b) => b.similarityScore - a.similarityScore);
      const top = items[0]?.similarityScore ?? 0;
      ranked = {
        results: items.filter((m) => m.similarityScore >= policy.weakMatchThreshold),
        allCandidates: items,
        topSimilarity: top,
        matchQuality: classifyMatchQuality(top, policy)
      };
      recall = { source: 'live_relayer', note: null };
    }
  } catch (err) {
    recall = {
      source: 'local_index',
      note: `live relayer failed: ${err instanceof Error ? err.message : String(err)}`
    };
  }

  // Live NAVI borrow pressure for Sui-tracked assets. Unavailable is recorded, not hidden.
  let navi: RiskCheckResult['navi'] = null;
  if (parsed.isSuiTrackedAsset) {
    const m = await fetchLiveNaviSuiMetrics({ tatumApiKey: readEnv('TATUM_API_KEY') });
    navi = { borrowUtilizationPct: m.borrowUtilizationPct, source: m.source, fetchedAt: m.fetchedAt };
  }

  const calibration = computeRiskCalibration({
    proposedLeverage: parsed.leverage,
    statelessConfidence,
    ranked,
    policy,
    liveNaviUtilizationPct: navi?.borrowUtilizationPct ?? null,
    isSuiTrackedAsset: parsed.isSuiTrackedAsset
  });

  return {
    parsed,
    statelessConfidence,
    calibration,
    matchedMemoryIds: ranked.results.map((m) => m.id),
    recall,
    navi,
    policyVersion: POLICY_VERSION
  };
}

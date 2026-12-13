/**
 * The memory query and the no-memory confidence for a parsed trade.
 * Shared by the live risk check and the 30-day replay, so both use the exact
 * same starting point. Pure: no network.
 */
import type { ParsedTradeIntent } from './riskPolicy.js';

export const PRESET_QUERIES: Record<string, { query: string; statelessConfidence: number }> = {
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

export function baselineFor(parsed: ParsedTradeIntent, tradeText: string): { query: string; statelessConfidence: number } {
  const preset = parsed.regimeId ? PRESET_QUERIES[parsed.regimeId] : undefined;
  return {
    query: preset?.query ?? tradeText,
    statelessConfidence: preset?.statelessConfidence ?? Math.min(92, 72 + Math.round(parsed.leverage * 3))
  };
}

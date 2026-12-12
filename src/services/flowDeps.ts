/**
 * Real wiring for callFlow on the server: Arc (viem), Morse, Binance prices
 * and the risk check. Kept separate so callFlow stays testable offline.
 */

import type { Hex } from 'viem';
import { arcServerWriter, readCall } from './arcLedger.js';
import type { FlowDeps } from './callFlow.js';
import { morseReadContext, readStoredCall } from './morseRead.js';
import { morseServerWriter } from './morseWrite.js';
import { fetchSpotPrice, fetchWindowSamples, PRICE_SOURCE_ID, SUPPORTED_ASSETS } from './priceFeed.js';
import { runRiskCheck } from './riskCheck.js';

export function serverFlowDeps(): FlowDeps {
  const arc = arcServerWriter();
  const morse = morseServerWriter();
  const readCtx = morseReadContext();
  return {
    readCall: (id: Hex) => readCall(id),
    runRiskCheck,
    fetchSpotPrice: (asset) => fetchSpotPrice(asset),
    fetchWindowSamples: (asset, side, start, end) => fetchWindowSamples(asset, side, start, end),
    priceSourceId: PRICE_SOURCE_ID,
    isSupportedAsset: (asset) => asset.trim().toUpperCase().replace(/\/.*$/, '') in SUPPORTED_ASSETS,
    writeVerdict: (v) => morse.writeVerdict(v),
    appendGrade: (id, g) => morse.appendGrade(id, g),
    readStoredVerdict: async (entryId) => {
      const c = await readStoredCall(readCtx, entryId);
      return { verdict: c.verdict, sha256: c.verdictSha256, grade: c.grade, gradeSha256: c.gradeSha256 };
    },
    anchor: (id, entryId, sha, end) => arc.anchor(id, entryId, sha, end),
    recordGrade: (id, outcome, sha) => arc.grade(id, outcome, sha),
    refund: (id) => arc.refund(id),
    newCallId: () => `rt-${globalThis.crypto.randomUUID()}`
  };
}
